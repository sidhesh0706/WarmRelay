"""HTTP API v1 adapter for API Gateway and the WarmRelay domain."""

import base64
import json
import logging
import os
import re
from decimal import Decimal
from functools import lru_cache
from uuid import UUID, uuid4

from .domain import PRIORITY, ApiError, apply_action, board, publish, update_demand

LOGGER = logging.getLogger(__name__)
LOGGER.setLevel(logging.INFO)
ACTIONS = {"CLAIM", "CANCEL", "PICK_UP", "DELIVER"}
ROLES = {"COORDINATOR", "VOLUNTEER"}


def json_value(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    raise TypeError(f"Unexpected JSON value type: {type(value).__name__}")


def response(status, payload):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "no-store"},
        "body": json.dumps(payload, default=json_value, separators=(",", ":")),
    }


def identity(event):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    actor = claims.get("username") or claims.get("sub")
    if not actor or claims.get("token_use") != "access":
        raise ApiError(401, "UNAUTHENTICATED", "Sign in with your volunteer or coordinator account.")
    groups = claims.get("cognito:groups", [])
    if isinstance(groups, str):
        groups = [group.strip().strip('"') for group in groups.strip("[]").split(",")]
    if not isinstance(groups, list):
        raise ApiError(403, "FORBIDDEN", "Your account does not have a WarmRelay role.")
    roles = ROLES.intersection(group for group in groups if isinstance(group, str))
    if len(roles) != 1:
        raise ApiError(403, "FORBIDDEN", "Your account does not have a single WarmRelay role.")
    return actor, next(iter(roles))


def request_body(event):
    try:
        raw = event.get("body") or ""
        if len(raw) > 8192:
            raise ValueError("Request exceeds maximum size")
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw, validate=True)
        body = json.loads(raw)
        if not isinstance(body, dict):
            raise ValueError("Expected an object")
        headers = {name.lower(): value for name, value in (event.get("headers") or {}).items()}
        key = str(UUID(headers.get("idempotency-key", "")))
    except (ValueError, TypeError, AttributeError):
        raise ApiError(400, "INVALID_REQUEST", "Provide a JSON object and a valid Idempotency-Key UUID.") from None
    return body, key


def require_role(actual, required):
    if actual != required:
        raise ApiError(403, "FORBIDDEN", "Your role cannot perform this action.")


def handle(event, repository):
    request_context = event.get("requestContext", {})
    request_id = request_context.get("requestId", "local")
    operation = "unknown"
    try:
        actor, role = identity(event)
        method = request_context.get("http", {}).get("method", "")
        path = event.get("rawPath", "")

        if method == "GET" and path == "/v1/state":
            operation = "state"
            result = response(200, board(repository.read(), actor, role))
        elif method == "POST" and re.fullmatch(r"/v1/shelters/[^/]+/demand", path):
            require_role(role, "COORDINATOR")
            operation = "update-demand"
            shelter_id = path.split("/")[3]
            body, key = request_body(event)
            outstanding = body.get("outstanding")
            priority = body.get("priority")
            version = body.get("expectedVersion")
            if (set(body) != {"outstanding", "priority", "expectedVersion"}
                    or type(outstanding) is not int or not 0 <= outstanding <= 10000
                    or not isinstance(priority, str) or priority not in PRIORITY
                    or type(version) is not int or not 0 <= version <= 2**53 - 1):
                raise ApiError(400, "INVALID_REQUEST",
                               "Provide 0-10000 whole blankets, CRITICAL/HIGH/STANDARD and a nonnegative version.")

            def transition(state):
                return 200, update_demand(state, shelter_id, outstanding, priority, version)

            status, payload = repository.mutate(actor, key, f"{operation}:{shelter_id}", body, transition)
            result = response(status, payload)
        elif method == "POST" and path == "/v1/runs":
            operation = "publish"
            require_role(role, "COORDINATOR")
            body, key = request_body(event)
            if set(body) != {"hubId", "shelterId"} or not all(isinstance(value, str) and value for value in body.values()):
                raise ApiError(400, "INVALID_REQUEST", "Provide a hubId and shelterId.")
            run_id = f"run-{uuid4().hex}"

            def transition(state):
                return 201, {"run": publish(state, body["hubId"], body["shelterId"], run_id)}

            status, payload = repository.mutate(actor, key, operation, body, transition)
            result = response(status, payload)
        elif method == "POST" and re.fullmatch(r"/v1/runs/[^/]+/actions", path):
            require_role(role, "VOLUNTEER")
            run_id = path.split("/")[3]
            body, key = request_body(event)
            action = body.get("action")
            version = body.get("expectedVersion")
            if set(body) != {"action", "expectedVersion"} or not isinstance(action, str) or action not in ACTIONS or type(version) is not int or version < 1:
                raise ApiError(400, "INVALID_REQUEST", "Provide a supported action and a positive integer expectedVersion.")
            operation = f"{action}:{run_id}"

            def transition(state):
                return 200, {"run": apply_action(state, run_id, action, version, actor)}

            status, payload = repository.mutate(actor, key, operation, body, transition)
            result = response(status, payload)
        else:
            raise ApiError(404, "RUN_NOT_FOUND", "The requested endpoint does not exist.")
    except ApiError as error:
        LOGGER.info("request=%s operation=%s status=%s code=%s", request_id, operation, error.status, error.code)
        return response(error.status, {"error": {"code": error.code, "message": error.message}})
    except Exception as error:
        # Log only the exception type. SDK messages can contain account or request details.
        LOGGER.error("request=%s operation=%s exception=%s", request_id, operation, type(error).__name__)
        return response(500, {"error": {"code": "INTERNAL_ERROR", "message": "Request could not be completed. Try again."}})

    LOGGER.info("request=%s operation=%s status=%s", request_id, operation, result["statusCode"])
    return result


@lru_cache(maxsize=1)
def live_repository():
    import boto3
    from .persistence import Repository

    return Repository(boto3.client("dynamodb"), os.environ["TABLE_NAME"])


def handler(event, _context):
    return handle(event, live_repository())
