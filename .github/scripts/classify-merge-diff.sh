#!/usr/bin/env bash
# Writes plan_only for the merge diff. ci-pr.yml only calls this script.
          set -euo pipefail
          # Event and ref come from the environment. Not from ${{ }}.
          if [ "${GITHUB_EVENT_NAME:-}" != pull_request ]; then
            exit 1
          fi
          case "${GITHUB_REF:-}" in
            refs/pull/*/merge) ;;
            *) exit 1 ;;
          esac
          read -r -a parents <<< "$(git rev-list --parents -n 1 HEAD)"
          if [ "${#parents[@]}" -ne 3 ]; then
            exit 1
          fi
          stdout_file="$(mktemp)"
          stderr_file="$(mktemp)"
          true_file="$(mktemp)"
          false_file="$(mktemp)"
          cleanup() { rm -f "$stdout_file" "$stderr_file" "$true_file" "$false_file"; }
          trap cleanup EXIT
          printf 'true\n' >"$true_file"
          printf 'false\n' >"$false_file"
          if ! git diff --raw --no-renames -z "HEAD^1" HEAD | bash .github/scripts/classify-pr-paths.sh >"$stdout_file" 2>"$stderr_file"; then
            exit 1
          fi
          verdict=''
          if cmp -s "$stdout_file" "$true_file"; then
            verdict=true
          elif cmp -s "$stdout_file" "$false_file"; then
            verdict=false
          else
            exit 1
          fi
          # Whole-.github/ base-vs-head drift detection.
          # Not a security boundary. Code-owner review of /.github/ stays the control.
          if [ "$verdict" = true ]; then
            diff_ec=0
            git diff --quiet "HEAD^1" HEAD -- .github || diff_ec=$?
            if [ "$diff_ec" -eq 1 ]; then
              verdict=false
              printf 'deny\t.github\tbase-head-drift\n' >>"$stderr_file"
            elif [ "$diff_ec" -ne 0 ]; then
              exit 1
            fi
          fi
          token=''
          attempt=0
          while [ "$attempt" -lt 5 ]; do
            attempt=$((attempt + 1))
            token="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
            if [ "${#token}" -ne 32 ]; then
              token=''
              continue
            fi
            if grep -F -a -q -- "$token" "$stderr_file"; then
              token=''
              continue
            fi
            break
          done
          if [ -z "$token" ]; then
            exit 1
          fi
          fence='````'
          echo "::stop-commands::${token}"
          cat "$stderr_file"
          {
            printf '%s\n' "$fence"
            cat "$stderr_file"
            printf '%s\n' "$fence"
          } >>"$GITHUB_STEP_SUMMARY"
          echo "::${token}::"
          if [ "$verdict" = true ]; then
            echo 'plan_only=true'
            echo 'plan_only=true' >>"$GITHUB_OUTPUT"
            echo 'plan_only=true' >>"$GITHUB_STEP_SUMMARY"
          elif [ "$verdict" = false ]; then
            echo 'plan_only=false'
            echo 'plan_only=false' >>"$GITHUB_OUTPUT"
            echo 'plan_only=false' >>"$GITHUB_STEP_SUMMARY"
          else
            exit 1
          fi

