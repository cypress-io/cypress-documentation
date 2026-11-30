#!/usr/bin/env bash
# Chooses which commit's build the Algolia rebuild indexes: the newest commit
# on main, back to and including this one, whose CI `Build` passed and whose
# `dist` artifact can still be downloaded.
#
# Rebuilds run one at a time, and a rebuild that queues cancels any rebuild
# already waiting, so the rebuild that runs last is not always the newest
# commit's. Indexing the newest built commit from whichever rebuild runs means
# the last one to finish always publishes the newest docs.
#
# A run never indexes a build older than a newer commit whose Build passed,
# even once that commit's artifact has expired, so re-running CI on an old
# commit can't take search back to its docs. Such a run writes `skip=true`.
#
# Otherwise writes `sha` and `run_id` to $GITHUB_OUTPUT. An empty `run_id`
# means this run's own build. Needs GH_TOKEN with `actions: read`.
set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}" "${GITHUB_OUTPUT:?}"
repo=$GITHUB_REPOSITORY
workflow_path=.github/workflows/ci.yml

choose() {
  echo "sha=$1" >>"$GITHUB_OUTPUT"
  echo "run_id=$2" >>"$GITHUB_OUTPUT"
}

skip() {
  echo "::notice::$1 Skipping the rebuild."
  echo "skip=true" >>"$GITHUB_OUTPUT"
  exit 0
}

# `gh api` with three attempts, so a passing 502 or rate limit doesn't fail
# the rebuild. A lookup that keeps failing still fails the step.
api() {
  local attempt
  for attempt in 1 2 3; do
    if gh api "$@"; then
      return 0
    fi
    if [ "$attempt" -lt 3 ]; then
      sleep $((attempt * ${GH_RETRY_DELAY:-5}))
    fi
  done
  return 1
}

commits=$(api "repos/$repo/commits?sha=main&per_page=30" --jq '.[].sha')
if [ -z "$commits" ]; then
  echo "::error::Could not list the commits on main."
  exit 1
fi

for sha in $commits; do
  if [ "$sha" = "$GITHUB_SHA" ]; then
    echo "Indexing this commit, $sha. No newer commit on main has a usable build."
    choose "$sha" ""
    exit 0
  fi

  run_id=$(api "repos/$repo/actions/runs?head_sha=$sha&event=push&per_page=20" \
    --jq "[.workflow_runs[] | select(.path == \"$workflow_path\")][0].id // empty")
  if [ -z "$run_id" ]; then
    echo "$sha: no CI run yet."
    continue
  fi

  build=$(api "repos/$repo/actions/runs/$run_id/jobs?per_page=100" \
    --jq '[.jobs[] | select(.name == "Build")][0].conclusion // "pending"')
  if [ "$build" != "success" ]; then
    echo "$sha: Build is $build."
    continue
  fi

  artifacts=$(api "repos/$repo/actions/runs/$run_id/artifacts" \
    --jq '[.artifacts[] | select(.name == "dist" and (.expired | not))] | length')
  if [ "$artifacts" -eq 0 ]; then
    skip "$sha, newer than this commit, passed its Build, but its build has expired."
  fi

  echo "Indexing $sha from run $run_id, the newest commit on main with a passing Build."
  choose "$sha" "$run_id"
  exit 0
done

skip "$GITHUB_SHA is not among the 30 newest commits on main, which had their own rebuilds."
