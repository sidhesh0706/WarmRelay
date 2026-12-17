"""DynamoDB snapshot updates with atomic, persistent mutation receipts."""

import hashlib
import json
import random
import time
from datetime import datetime, timezone
from uuid import uuid4

from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError, ConnectionError, HTTPClientError

from .domain import ApiError, initial_state

STATE_KEY = "DEMO#STATE"
MAX_ATTEMPTS = 7
SERIALIZER = TypeSerializer()
DESERIALIZER = TypeDeserializer()


def serialize(item):
    return {name: SERIALIZER.serialize(value) for name, value in item.items()}


def deserialize(item):
    return {name: DESERIALIZER.deserialize(value) for name, value in item.items()}


def fingerprint(value):
    canonical = json.dumps(value, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def retryable_conflict(error):
    code = error.response["Error"]["Code"]
    if code != "TransactionCanceledException":
        return code == "TransactionConflictException"
    # Some responses omit cancellation details. Preserve bounded retries there,
    # but never treat a known validation failure as a competing writer.
    reasons = {r.get("Code") for r in error.response.get("CancellationReasons", [])}
    return reasons <= {None, "None", "ConditionalCheckFailed", "TransactionConflict",
                       "ThrottlingError", "ProvisionedThroughputExceeded"}


class Repository:
    """One consistent state item holds the small demo's inventory, demand and runs.

    Writes compare the snapshot revision and conditionally append a separate receipt
    in the same DynamoDB transaction. A retry re-evaluates business constraints on
    fresh committed data. The aggregate is intentionally limited to this small demo.
    """

    def __init__(self, client, table_name):
        self.client = client
        self.table_name = table_name

    def get_item(self, key):
        result = self.client.get_item(
            TableName=self.table_name, Key=serialize({"pk": key}), ConsistentRead=True,
        )
        return deserialize(result["Item"]) if "Item" in result else None

    def state_item(self):
        item = self.get_item(STATE_KEY)
        if item is None:
            raise ApiError(503, "SERVICE_UNAVAILABLE", "The relief scenario has not been initialized.")
        return item

    def read(self):
        return self.state_item()["state"]

    def mutate(self, actor, key, operation, body, transition):
        try:
            return self._commit(actor, key, operation, body, transition)
        except (ConnectionError, HTTPClientError) as error:
            # A timeout can occur after commit. Only a same-key retry is safe.
            raise ApiError(503, "SERVICE_UNAVAILABLE", "Retry using the same operation key.") from error

    def _commit(self, actor, key, operation, body, transition):
        request_hash = fingerprint({"operation": operation, "body": body})
        generation = None
        for attempt in range(MAX_ATTEMPTS):
            item = self.state_item()
            if generation is None:
                generation = item["generation"]
            if generation != item["generation"]:
                raise ApiError(409, "STALE_VERSION", "The demonstration scenario changed. Refresh and try again.")

            receipt_key = "OP#" + fingerprint([generation, actor, key])
            receipt = self.get_item(receipt_key)
            if receipt is not None:
                if receipt["requestHash"] != request_hash:
                    raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This operation key has already been used for a different request.")
                return int(receipt["status"]), receipt["response"]

            old_revision = item["revision"]
            status, payload = transition(item["state"])
            item["revision"] = old_revision + 1
            event = {
                "pk": receipt_key, "generation": generation, "revision": item["revision"],
                "actor": actor, "operation": operation, "requestHash": request_hash,
                "status": status, "response": payload,
                "committedAt": datetime.now(timezone.utc).isoformat(),
            }
            try:
                self.client.transact_write_items(TransactItems=[
                    {"Put": {
                        "TableName": self.table_name, "Item": serialize(item),
                        "ConditionExpression": "#revision = :revision AND #generation = :generation",
                        "ExpressionAttributeNames": {"#revision": "revision", "#generation": "generation"},
                        "ExpressionAttributeValues": serialize({":revision": old_revision, ":generation": generation}),
                    }},
                    {"Put": {
                        "TableName": self.table_name, "Item": serialize(event),
                        "ConditionExpression": "attribute_not_exists(pk)",
                    }},
                ])
                return status, payload
            except ClientError as error:
                if not retryable_conflict(error):
                    raise
                if attempt + 1 == MAX_ATTEMPTS:
                    break
                time.sleep(min(0.02 * (2 ** attempt), 0.4) + random.uniform(0, 0.03))

        raise ApiError(503, "SERVICE_UNAVAILABLE", "The dispatch service is busy. Retry using the same operation key.")

    def seed(self, *, reset=False):
        item = {"pk": STATE_KEY, "generation": uuid4().hex, "revision": 0, "state": initial_state()}
        if reset:
            previous = self.state_item()
            self.client.put_item(
                TableName=self.table_name, Item=serialize(item),
                ConditionExpression="#revision = :revision AND #generation = :generation",
                ExpressionAttributeNames={"#revision": "revision", "#generation": "generation"},
                ExpressionAttributeValues=serialize({":revision": previous["revision"], ":generation": previous["generation"]}),
            )
        else:
            self.client.put_item(TableName=self.table_name, Item=serialize(item), ConditionExpression="attribute_not_exists(pk)")
        return item["generation"]
