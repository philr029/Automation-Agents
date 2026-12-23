#!/bin/sh
# Reads xcodebuild output on stdin, prints the lines worth reading, and turns
# compiler errors and test failures into GitHub annotations so they show up
# on the pull request. Exit status is xcodebuild's, via `set -o pipefail`.
awk '
/: error: / {
    line = $0
    if (match(line, /^\/[^:]+:[0-9]+/)) {
        loc = substr(line, RSTART, RLENGTH)
        n = split(loc, parts, ":")
        file = parts[1]; sub(/^.*\/PRAIWallpaperStudio\/PRAIWallpaperStudio/, "PRAIWallpaperStudio/PRAIWallpaperStudio", file)
        msg = line; sub(/^.*: error: /, "", msg)
        if (!seen[line]++) printf "::error file=%s,line=%s::%s\n", file, parts[2], msg
    } else if (!seen[line]++) {
        msg = line; sub(/^.*error: /, "", msg)
        printf "::error::%s\n", msg
    }
}
/error:|warning: unre|Test Case .* (passed|failed)|Test Suite .* (passed|failed)|Executed [0-9]+ tests|\*\* (TEST|BUILD)|Testing failed|xcodebuild: / { print }
'
