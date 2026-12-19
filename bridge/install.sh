#!/bin/sh
# Install a release of the GM bridge of swg-gamemaster into a SWG Source server's checkout (swg-main).
#
#   sh ./install.sh --check <swg-main>        say what is installed and what is not; change nothing
#   sh ./install.sh <swg-main>                add the bridge's scripts and edit five of the game's files
#   sh ./install.sh --with-src <swg-main>     also patch the C++ chat server (tells to the agents' names)
#
# It changes only files under <swg-main>/dsrc (and <swg-main>/src with --with-src). It checks
# everything first and changes nothing when anything would not apply cleanly. It does not compile,
# configure or restart the game: it prints those steps. Run it again: what is installed is left as it is.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
check=0
withsrc=0
main=""

die() {
  echo "install.sh: $*" >&2
  exit 2
}

usage() {
  sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

while [ $# -gt 0 ]; do
  case "$1" in
    --check) check=1 ;;
    --with-src) withsrc=1 ;;
    -h | --help) usage ;;
    -*) die "unknown option $1 (see --help)" ;;
    *) [ -z "$main" ] || die "one swg-main folder only"; main=$1 ;;
  esac
  shift
done
[ -n "$main" ] || die "give the swg-main folder of your server (see --help)"
command -v git >/dev/null 2>&1 || die "git is needed (to apply the patches)"
[ -f "$here/release.json" ] || die "run it from the unpacked release (release.json is missing)"

dsrc="$main/dsrc"
[ -d "$dsrc/sku.0/sys.server/compiled/game/script" ] || die "$dsrc/sku.0/sys.server/compiled/game/script is not there: is $main a swg-main checkout?"
bridge=$(sed -n 's/^  "bridge": \([0-9][0-9]*\),*$/\1/p' "$here/release.json" | head -n 1)
echo "GM bridge $bridge into $main"

# git apply relative to a folder, whether it is a repository of its own, a folder of one, or no repository
apply_in() { # folder patch [git apply options]
  folder=$1
  patch=$2
  shift 2
  top=$(git -C "$folder" rev-parse --show-toplevel 2>/dev/null || true)
  if [ -n "$top" ]; then
    real=$(cd "$folder" && pwd -P)
    toreal=$(cd "$top" && pwd -P)
    if [ "$real" = "$toreal" ]; then
      git -C "$folder" apply "$@" "$patch"
    else
      git -C "$top" apply --directory="${real#"$toreal"/}" "$@" "$patch"
    fi
  else
    (cd "$folder" && git apply "$@" "$patch")
  fi
}

# state of one patch: applied, open (applies cleanly) or conflict
patch_state() { # folder patch
  if apply_in "$1" "$2" --reverse --check >/dev/null 2>&1; then
    echo applied
  elif apply_in "$1" "$2" --check >/dev/null 2>&1; then
    echo open
  else
    echo conflict
  fi
}

missing=0
conflicts=0

# 1. the bridge's own scripts: each absent (to add), the same (installed), or different (a conflict)
for f in $(cd "$here/files/dsrc" && find . -type f | sed 's|^\./||' | sort); do
  if [ ! -e "$dsrc/$f" ]; then
    echo "  to add       $f"
    missing=$((missing + 1))
  elif cmp -s "$here/files/dsrc/$f" "$dsrc/$f"; then
    echo "  installed    $f"
  else
    echo "  DIFFERENT    $f (another version is there: remove it, or install the release it came from)"
    conflicts=$((conflicts + 1))
  fi
done

# 2. the edits to the game's own files
state=$(patch_state "$dsrc" "$here/patches/dsrc.patch")
echo "  dsrc edits   $state (base_player, base_class, survey_tool_script, terminal_newsnet.tpf, reserved.tab)"
[ "$state" = open ] && missing=$((missing + 1))
if [ "$state" = conflict ]; then
  conflicts=$((conflicts + 1))
  echo "The dsrc patch does not match this checkout." >&2
  apply_in "$dsrc" "$here/patches/dsrc.patch" --reverse --check >&2 || true
fi

srcstate=""
if [ -f "$here/patches/src.patch" ]; then
  if [ -d "$main/src/engine" ]; then
    srcstate=$(patch_state "$main/src" "$here/patches/src.patch")
  else
    srcstate="no $main/src/engine"
  fi
  echo "  chat server  $srcstate (src.patch: tells to the agents' names)"
  if [ "$withsrc" = 1 ]; then
    [ "$srcstate" = open ] && missing=$((missing + 1))
    [ "$srcstate" = applied ] || [ "$srcstate" = open ] || conflicts=$((conflicts + 1))
    if [ "$srcstate" = conflict ]; then
      echo "The chat server patch does not match this checkout." >&2
      apply_in "$main/src" "$here/patches/src.patch" --reverse --check >&2 || true
    fi
  fi
elif [ "$withsrc" = 1 ]; then
  die "this release has no chat server patch (it was cut without --src)"
fi

if [ "$check" = 1 ]; then
  if [ "$conflicts" -gt 0 ]; then
    echo "not installed: $conflicts part(s) differ from this release"
    exit 1
  fi
  if [ "$missing" -gt 0 ]; then
    echo "not installed: $missing part(s) to add (run without --check)"
    exit 1
  fi
  echo "installed: GM bridge $bridge (compile and restart the game for it to run; then ask it hello)"
  exit 0
fi

if [ "$conflicts" -gt 0 ]; then
  echo "nothing was changed: $conflicts part(s) would not apply cleanly (see above)" >&2
  exit 1
fi

for f in $(cd "$here/files/dsrc" && find . -type f | sed 's|^\./||' | sort); do
  if [ ! -e "$dsrc/$f" ]; then
    mkdir -p "$(dirname "$dsrc/$f")"
    cp "$here/files/dsrc/$f" "$dsrc/$f"
  fi
done
# the game's files keep their trailing tabs and Windows line endings: not whitespace errors
[ "$state" = open ] && apply_in "$dsrc" "$here/patches/dsrc.patch" --whitespace=nowarn
[ "$withsrc" = 1 ] && [ "$srcstate" = open ] && apply_in "$main/src" "$here/patches/src.patch" --whitespace=nowarn

cat <<EOF
Installed GM bridge $bridge into $main. Next, in this order:

1. Compile what changed, from $main:
     ant compile_java compile_tab compile_tpf
EOF
if [ "$withsrc" = 1 ]; then
  cat <<EOF
   and the C++ server, including the chat server (a long build):
     ant compile_src compile_chat
EOF
fi
cat <<EOF
2. Configuration, in exe/linux/localOptions.cfg (or your server's own options file):
     [ChatServer]
     agentChatName=GM,Support     (only with the chat server patch: the names players tell, the two the game reserves)
   Leave [GameServer] gmBridgeEval unset: it lets an agent run code inside the game.
3. Restart the game, with nobody online and after a backup of its database.
4. Check it: the bridge answers hello with its version and verbs.
     docker compose exec core bun /app/swg-source-mcp.mjs --bridge-check
   (from the swg-gamemaster stack), or by hand, see README.md.
EOF
