#!/usr/bin/env bash
set -euo pipefail

usage() {
    printf 'Usage: bash tests/phase17-ui.sh {navigation|management|editors} | {manual|visual|states} [menu-width [light|dark]]\n' >&2
    exit 2
}

mode=${1:-}
width=${2:-500}
theme=${3:-light}
case "$mode" in
    navigation|management|editors) [[ $# -eq 1 ]] || usage ;;
    manual|visual|states)
        [[ $# -le 3 && "$width" =~ ^[1-9][0-9]{2,3}$ && ( "$theme" == light || "$theme" == dark ) ]] || usage
        (( width >= 300 && width <= 2000 )) || usage
        ;;
    *) usage ;;
esac

if [[ "$mode" == manual ]]; then
    shell_help=$(gnome-shell --help)
    if [[ "$shell_help" =~ (^|[[:space:]])--nested([[:space:]]|$) ]]; then
        compositor=--nested
        [[ -n ${DISPLAY:-} ]] || {
            printf 'Open this command from the Wayland desktop. The legacy nested compositor needs the desktop DISPLAY.\n' >&2
            exit 1
        }
        outer_display=("DISPLAY=$DISPLAY")
        if [[ -n ${XAUTHORITY:-} ]]; then
            outer_display+=("XAUTHORITY=$XAUTHORITY")
        fi
    else
        compositor=--devkit
        [[ -x /usr/libexec/mutter-devkit ]] || {
            printf 'Mutter Devkit is unavailable (/usr/libexec/mutter-devkit).\n' >&2
            exit 1
        }
        for dependency in pipewire wireplumber; do
            command -v "$dependency" >/dev/null || {
                printf '%s is required for the isolated Mutter Devkit display.\n' "$dependency" >&2
                exit 1
            }
        done
    fi
    compositor_flags=()
    if [[ "$shell_help" =~ (^|[[:space:]])--no-x11([[:space:]]|$) ]]; then
        compositor_flags+=(--no-x11)
    fi
    [[ -n "${WAYLAND_DISPLAY:-}" ]] || {
        printf 'Run the manual check from a Wayland desktop session.\n' >&2
        exit 1
    }
    case "$WAYLAND_DISPLAY" in
        /*) host_socket=$WAYLAND_DISPLAY ;;
        *) host_socket=${XDG_RUNTIME_DIR:?A Wayland runtime directory is required}/$WAYLAND_DISPLAY ;;
    esac
    [[ -S "$host_socket" ]] || {
        printf 'No existing Wayland socket at %s.\n' "$host_socket" >&2
        exit 1
    }
fi

repo=$(cd "$(dirname "$0")/.." && pwd)
uuid=todo-md@ertugrulsefal.github.com
profile=$(mktemp -d /tmp/todo-md-phase17.XXXXXXXX)
cleanup_profile() {
    local attempt
    for ((attempt = 0; attempt < 10; attempt++)); do
        rm -rf -- "$profile" 2>/dev/null && return 0
        sleep 0.2
    done
    printf 'Could not remove temporary test profile: %s\n' "$profile" >&2
    return 1
}
trap cleanup_profile EXIT
mkdir -m 700 "$profile"/{home,config,data,cache,state,runtime,tmp}

isolated=(env -i "PATH=$PATH" "LANG=${LANG:-C.UTF-8}"
    "HOME=$profile/home" "XDG_CONFIG_HOME=$profile/config" "XDG_DATA_HOME=$profile/data"
    "XDG_CACHE_HOME=$profile/cache" "XDG_STATE_HOME=$profile/state"
    "XDG_RUNTIME_DIR=$profile/runtime" "TMPDIR=$profile/tmp"
    XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland GSETTINGS_BACKEND=keyfile
    GIO_USE_VFS=local LIBGL_ALWAYS_SOFTWARE=1 SHELL_BACKGROUND_IMAGE=/usr/share/gnome-shell/perf-background.xml
    "TODO_MD_SMOKE=$repo/tests/smoke.sh")

if [[ -n ${TODO_MD_PHASE17_ZIP:-} ]]; then
    package=$(realpath -- "$TODO_MD_PHASE17_ZIP")
else
    stage=$profile/source
    mkdir -p "$stage/tools"
    cp "$repo/tools/make-package.sh" "$stage/tools/"
    cp -R "$repo/LICENSE" "$repo/$uuid" "$stage/"
    "${isolated[@]}" bash "$stage/tools/make-package.sh" > "$profile/package.log" 2>&1 || {
        cat "$profile/package.log"
        exit 1
    }
    packages=("$stage"/dist/"$uuid"-*.zip)
    package=${packages[0]}
fi
install_dir="$profile/data/gnome-shell/extensions/$uuid"
mkdir -p "$install_dir"
unzip -q "$package" -d "$install_dir"
glib-compile-schemas --strict "$install_dir/schemas"
fixture=$repo/tests/phase17-fixture.md
if [[ "$mode" == manual && -n ${TODO_MD_PHASE17_FIXTURE:-} ]]; then
    fixture=$TODO_MD_PHASE17_FIXTURE
fi
if [[ "$mode" != states ]]; then
    cp -- "$fixture" "$profile/home/todo.md"
fi

settings=("${isolated[@]}" gsettings)
extension_settings=("${settings[@]}" --schemadir "$install_dir/schemas" set org.gnome.shell.extensions.todo-md)
"${settings[@]}" set org.gnome.shell enabled-extensions "['$uuid']"
"${settings[@]}" set org.gnome.desktop.interface enable-animations false
"${settings[@]}" set org.gnome.desktop.interface color-scheme "prefer-$theme"
"${extension_settings[@]}" menu-width "$width"
"${extension_settings[@]}" max-menu-height 285
"${extension_settings[@]}" saved-views "[('daily', 'Daily', [], 'daily', 'any', 'any', false, 'file'), ('important', 'Important', [], 'any', 'starred', 'any', false, 'file')]"

if [[ "$mode" == manual ]]; then
    trap 'exit 130' INT
    trap 'exit 143' TERM
    cat > "$profile/run-in-test-session.sh" <<'RUN_IN_TEST_SESSION'
#!/usr/bin/env bash
set -euo pipefail
profile=$(cd "$(dirname "$0")" && pwd)
if [[ ! -r "$profile/tmp/bus-address" ]]; then
    printf 'The isolated bus is not ready.\n' >&2
    exit 1
fi
exec env -i "PATH=$PATH" "LANG=${LANG:-C.UTF-8}" \
    "HOME=$profile/home" "XDG_CONFIG_HOME=$profile/config" "XDG_DATA_HOME=$profile/data" \
    "XDG_CACHE_HOME=$profile/cache" "XDG_STATE_HOME=$profile/state" \
    "XDG_RUNTIME_DIR=$profile/runtime" "TMPDIR=$profile/tmp" \
    XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland GSETTINGS_BACKEND=keyfile \
    WAYLAND_DISPLAY=todo-md-phase17 "DBUS_SESSION_BUS_ADDRESS=$(<"$profile/tmp/bus-address")" "$@"
RUN_IN_TEST_SESSION
    printf 'Isolated Wayland window (%s), %s px, %s appearance.\n' "$compositor" "$width" "$theme"
    printf 'Fixture: %s\nOpen Todo MD in the test panel. Close the window to end the check.\n' "$profile/home/todo.md"
    printf 'Test-session CLI: bash %q gnome-extensions info %s\n' "$profile/run-in-test-session.sh" "$uuid"
    if [[ "$compositor" == --nested ]]; then
        "${isolated[@]}" "${outer_display[@]}" "WAYLAND_DISPLAY=$host_socket" dbus-run-session -- bash -euc '
            umask 077
            printf "%s\n" "$DBUS_SESSION_BUS_ADDRESS" > "$TMPDIR/bus-address"
            exec gnome-shell --nested --wayland "$@" --wayland-display todo-md-phase17
        ' bash "${compositor_flags[@]}"
        exit 0
    fi
    "${isolated[@]}" "WAYLAND_DISPLAY=$host_socket" dbus-run-session -- bash -euc '
        umask 077
        printf "%s\n" "$DBUS_SESSION_BUS_ADDRESS" > "$TMPDIR/bus-address"
        export PIPEWIRE_RUNTIME_DIR="$XDG_RUNTIME_DIR" PIPEWIRE_REMOTE=pipewire-0
        log=$TMPDIR/pipewire.log
        pipewire > "$log" 2>&1 &
        pipewire_pid=$!
        wireplumber_pid=
        cleanup() {
            if [[ -n "$wireplumber_pid" ]]; then
                kill "$wireplumber_pid" 2>/dev/null || true
                wait "$wireplumber_pid" 2>/dev/null || true
            fi
            kill "$pipewire_pid" 2>/dev/null || true
            wait "$pipewire_pid" 2>/dev/null || true
        }
        trap cleanup EXIT
        trap "exit 130" INT
        trap "exit 143" TERM

        for ((attempt = 0; attempt < 100; attempt++)); do
            [[ -S "$PIPEWIRE_RUNTIME_DIR/$PIPEWIRE_REMOTE" ]] && break
            kill -0 "$pipewire_pid" 2>/dev/null || break
            sleep 0.05
        done
        if [[ ! -S "$PIPEWIRE_RUNTIME_DIR/$PIPEWIRE_REMOTE" ]] || ! kill -0 "$pipewire_pid" 2>/dev/null; then
            printf "The isolated PipeWire daemon did not become ready.\n" >&2
            cat "$log" >&2
            exit 1
        fi
        printf "Isolated PipeWire socket ready: %s/%s\n" "$PIPEWIRE_RUNTIME_DIR" "$PIPEWIRE_REMOTE"
        wireplumber --profile policy > "$TMPDIR/wireplumber.log" 2>&1 &
        wireplumber_pid=$!
        gnome-shell --devkit --wayland "$@" --wayland-display todo-md-phase17
    ' bash "${compositor_flags[@]}"
    exit 0
fi

automation=phase17-navigation.js
marker=PHASE17_NAVIGATION_OK
monitor_width=1280
if [[ "$mode" == management ]]; then
    automation=phase17-management.js
    marker=PHASE17_MANAGEMENT_OK
elif [[ "$mode" == editors ]]; then
    automation=phase17-editors.js
    marker=PHASE17_EDITORS_OK
elif [[ "$mode" == states ]]; then
    automation=phase18-states.js
    marker=PHASE18_STATES_OK
elif [[ "$mode" == visual ]]; then
    automation=phase17-visual.js
    marker=PHASE17_VISUAL_CAPTURED
    if (( width + 120 > monitor_width )); then
        monitor_width=$(( width + 120 ))
    fi
fi

if ! "${isolated[@]}" "TODO_MD_CAPTURE_DIR=$profile" "TODO_MD_TEST_THEME=$theme" timeout --kill-after=5s 45s dbus-run-session -- gnome-shell \
    --headless --virtual-monitor "${monitor_width}x720" --wayland-display todo-md-phase17 \
    --automation-script "$repo/tests/$automation" > "$profile/shell.log" 2>&1 ||
    ! rg -q "$marker$" "$profile/shell.log" ||
    ! rg -Fq "OK: $uuid is ACTIVE" "$profile/shell.log"; then
    cat "$profile/shell.log"
    exit 1
fi
rg "$marker\$|Phase 17 (navigation|management|editors):|is ACTIVE\$" "$profile/shell.log"

if [[ "$mode" == visual ]]; then
    [[ -s "$profile/all.png" && -s "$profile/category.png" && -s "$profile/filters.png" ]]
    capture_dir=$(mktemp -d "/tmp/todo-md-phase17-visual.$width.$theme.XXXXXXXX")
    cp "$profile"/{all,home,category,filters,task-actions,task-form,tag-form,category-form,filter-form}.png "$capture_dir/"
    printf 'Captured isolated GNOME Shell, %s px, %s appearance:\n' "$width" "$theme"
    printf '%s\n' "$capture_dir"/{all,home,category,filters,task-actions,task-form,tag-form,category-form,filter-form}.png
fi

if [[ "$mode" == states ]]; then
    capture_dir=$(mktemp -d "/tmp/todo-md-phase18-states.$width.$theme.XXXXXXXX")
    cp "$profile"/{missing,empty-file,empty-category,empty-filter,unreadable}.png "$capture_dir/"
    printf 'Captured isolated GNOME Shell, %s px, %s appearance:\n%s\n' "$width" "$theme" "$capture_dir"
fi
