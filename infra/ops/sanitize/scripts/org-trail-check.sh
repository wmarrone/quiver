#!/bin/sh
# Confirms the organization trail records RDS management events. Does not call AWS.
# An operator runs the check and writes the event id in the first-run record.
set -eu
echo "organization trail records RDS management events"
echo "not run"
exit 2
