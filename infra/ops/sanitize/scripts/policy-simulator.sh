#!/bin/sh
# AC 25 and AC 27. Prints the cases. Does not call AWS.
# An operator runs the simulator and writes the decision in the first-run record.
set -eu
echo "AC 25 DescribeTasks include TAGS on the sanitize cluster, without ListTagsForResource"
echo "AC 25 StopTask on a task tagged quiver:sanitize-run, and a deny on any other task"
echo "AC 27 AddTags on create of a clone cluster and instance when the sanitize-clone tag is absent"
echo "AC 27 renew quiver:ttl only, on a cluster and an instance that already carry the tag"
echo "AC 27 deny any other tag key, and deny tag changes from the reaper role"
echo "ListRecoveryPointsByResource is read-only on *, because a recovery point is not an RDS cluster ARN"
echo "not run"
exit 2
