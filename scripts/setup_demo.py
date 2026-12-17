"""Seed a deployed demo and create its three private sign-in accounts."""

import argparse
import json
import os
import secrets
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

from backend.warmrelay.persistence import Repository, STATE_KEY

USERS = {"coord-01": "COORDINATOR", "vol-01": "VOLUNTEER", "vol-02": "VOLUNTEER"}


def stack_outputs(session, stack):
    result = session.client("cloudformation").describe_stacks(StackName=stack)
    return {output["OutputKey"]: output["OutputValue"] for output in result["Stacks"][0]["Outputs"]}


def credentials_file(path, output):
    path = path.resolve()
    if path.is_relative_to(Path(__file__).resolve().parents[1]):
        raise ValueError("Save demo credentials outside the project repository.")
    config = {"apiUrl": output["ApiUrl"], "userPoolId": output["UserPoolId"],
              "clientId": output["UserPoolClientId"]}
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        if any(data.get(key) != value for key, value in config.items()):
            raise ValueError("Existing credentials belong to a different deployment.")
        return data

    data = {**config, "users": {user: "Wm7!" + secrets.token_urlsafe(20) for user in USERS}}
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2)
        handle.write("\n")
    return data


def setup(session, stack, path, reset=False):
    output = stack_outputs(session, stack)
    data = credentials_file(path, output)
    repository = Repository(session.client("dynamodb"), output["TableName"])
    if repository.get_item(STATE_KEY) is None:
        repository.seed()
    elif reset:
        repository.seed(reset=True)

    cognito = session.client("cognito-idp")
    for username, role in USERS.items():
        if not reset:
            try:
                cognito.admin_create_user(UserPoolId=output["UserPoolId"], Username=username,
                                          TemporaryPassword=data["users"][username], MessageAction="SUPPRESS")
            except ClientError as error:
                if error.response["Error"]["Code"] != "UsernameExistsException":
                    raise
            cognito.admin_set_user_password(UserPoolId=output["UserPoolId"], Username=username,
                                            Password=data["users"][username], Permanent=True)
            cognito.admin_add_user_to_group(UserPoolId=output["UserPoolId"], Username=username, GroupName=role)
    print("Synthetic state ready." if not reset else "Synthetic state reset.")
    print(f"API URL: {output['ApiUrl']}")
    print(f"Cognito pool: {output['UserPoolId']}")
    print(f"Cognito public client: {output['UserPoolClientId']}")
    print("Three demo accounts configured; passwords kept in the local credential file." if not reset else "Demo account passwords unchanged.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", default="warmrelay")
    parser.add_argument("--region", default="ap-south-1")
    parser.add_argument("--stack", default="warmrelay-dev")
    parser.add_argument("--credentials-file", required=True, type=Path)
    parser.add_argument("--reset", action="store_true", help="Replace only the fictional scenario during coordinated maintenance.")
    args = parser.parse_args()
    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    setup(session, args.stack, args.credentials_file, args.reset)


if __name__ == "__main__":
    main()
