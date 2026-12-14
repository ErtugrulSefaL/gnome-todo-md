import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

export const UUID = 'todo-md@ertugrulsefal.github.com';
const todoPath = GLib.build_filenamev([GLib.get_home_dir(), 'todo.md']);

// Shell can finish startup while importing the automation module. In that
// case it calls init but misses the startup-complete signal that triggers run.
export function automation(test) {
    let pending;
    return {
        init() {
            pending = test().catch(error => {
                logError(error, 'Todo MD failed ' + test.name);
            }).finally(() => global.context.terminate());
        },
        run() {
            return pending ?? test();
        },
    };
}

export function defaultSeat() {
    const backend = global.stage.context?.get_backend() ?? Clutter.get_default_backend();
    return backend.get_default_seat();
}

export function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

export async function until(condition, message) {
    const deadline = GLib.get_monotonic_time() + 5_000_000;
    do {
        if (condition()) {
            return;
        }
        await sleep(30);
    } while (GLib.get_monotonic_time() < deadline);
    throw new Error(message);
}

export function read(path = todoPath) {
    const file = Gio.File.new_for_path(path);
    return new TextDecoder().decode(file.load_contents(null)[1]);
}

export function write(text, path = todoPath) {
    const file = Gio.File.new_for_path(path);
    file.replace_contents(new TextEncoder().encode(text),
        null, false, Gio.FileCreateFlags.NONE, null);
}

export function actors(root) {
    return [root, ...root.get_children().flatMap(actors)];
}

export function control(root, name) {
    return actors(root).find(actor => typeof name === 'string'
        ? actor.accessible_name === name : name.test(actor.accessible_name ?? ''));
}

export function click(root, name) {
    const button = control(root, name);
    assert(button instanceof St.Button && button.mapped, `Missing visible button ${name}`);
    button.emit('clicked', 1);
}

export function entryHasFocus(entry) {
    return entry instanceof St.Entry && (entry.has_key_focus() || entry.clutter_text.has_key_focus());
}

export async function press(keyboard, key) {
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
    await sleep(90);
}

export function smoke() {
    const process = Gio.Subprocess.new(['bash', GLib.getenv('TODO_MD_SMOKE')], Gio.SubprocessFlags.STDOUT_PIPE);
    return new Promise((resolve, reject) => {
        process.communicate_utf8_async(null, null, (subprocess, result) => {
            try {
                const [, output] = subprocess.communicate_utf8_finish(result);
                assert(subprocess.get_successful() && output.includes('is ACTIVE'),
                    `The isolated extension did not report ACTIVE: ${output}`);
                console.log(output.trim());
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    });
}
