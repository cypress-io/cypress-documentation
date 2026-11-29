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
# Writes `sha` and `run_id` to $GITHUB_OUTPUT. An empty `run_id` means this
# run's own build. Needs GH_TOKEN with `actions: read`.
set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}" "${GITHUB_OUTPUT:?}"
repo=$GITHUB_REPOSITORY
workflow_path=.github/workflows/ci.yml

choose() {
  echo "sha=$1" >>"$GITHUB_OUTPUT"
  echo "run_id=$2" >>"$GITHUB_OUTPUT"
}

commits=$(gh api "repos/$repo/commits?sha=main&per_page=30" --jq '.[].sha')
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

  run_id=$(gh api "repos/$repo/actions/runs?head_sha=$sha&event=push&per_page=20" \
    --jq "[.workflow_runs[] | select(.path == \"$workflow_path\")][0].id // empty")
  if [ -z "$run_id" ]; then
    echo "$sha: no CI run yet."
    continue
  fi

  build=$(gh api "repos/$repo/actions/runs/$run_id/jobs?per_page=100" \
    --jq '[.jobs[] | select(.name == "Build")][0].conclusion // "pending"')
  if [ "$build" != "success" ]; then
    echo "$sha: Build is $build."
    continue
  fi

  artifacts=$(gh api "repos/$repo/actions/runs/$run_id/artifacts" \
    --jq '[.artifacts[] | select(.name == "dist" and (.expired | not))] | length')
  if [ "$artifacts" -eq 0 ]; then
    echo "$sha: no dist artifact left."
    continue
  fi

  echo "Indexing $sha from run $run_id, the newest commit on main with a passing Build."
  choose "$sha" "$run_id"
  exit 0
done

# This commit is more than 30 commits behind main. Its own build is the one
# known to be good, and a newer commit's rebuild replaces it.
echo "::warning::$GITHUB_SHA is not among the 30 newest commits on main. Indexing it anyway."
choose "$GITHUB_SHA" ""
