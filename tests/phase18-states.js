import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

import {UUID, actors, assert, automation, click, control, defaultSeat, entryHasFocus, press, read, smoke, until, write} from './saved-views-shell.js';

async function capture(actor, name) {
    await sleep(120);
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    const directory = GLib.getenv('TODO_MD_CAPTURE_DIR');
    const file = Gio.File.new_for_path(GLib.build_filenamev([directory, `${name}.png`]));
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    try {
        await new Shell.Screenshot().screenshot_area(Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)),
            Math.floor(width), Math.floor(height), stream);
    } finally {
        stream.close(null);
    }
}

async function testStates() {
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj?._indicator,
        'Todo MD did not enable');
    const ext = Main.extensionManager.lookup(UUID).stateObj;
    const {menu} = ext._indicator;
    const content = ext._contentSection.actor;
    const sidebar = ext._sidebar.list;
    const settings = ext._settings;
    const keyboard = defaultSeat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const home = GLib.get_home_dir();
    const defaultPath = GLib.build_filenamev([home, 'todo.md']);
    const blockedPath = GLib.build_filenamev([home, 'unreadable.md']);
    const blocked = Gio.File.new_for_path(blockedPath);
    const exists = path => Gio.File.new_for_path(path).query_exists(null);
    const hasText = text => actors(content).some(actor => actor.mapped && actor.text === text);
    const expect = text => until(() => hasText(text), `Missing state: ${text}`);
    const waitFile = () => until(() => !ext._file.pending, 'The todo file did not settle');
    const action = name => control(content, name);
    const keyActivate = async button => {
        assert(button?.mapped && button.can_focus, 'The expected action is not keyboard-accessible');
        button.grab_key_focus();
        await press(keyboard, Clutter.KEY_Return);
    };

    const openEditor = async button => {
        await keyActivate(button);
        await until(() => ext._management.actor?.mapped, 'Keyboard activation did not open the editor');
    };

    await smoke();
    assert(!exists(defaultPath), 'The state test requires a fresh fixture');
    menu.open(false);
    await expect('Add your first task');
    assert(ext._menu.width === 500 && menu.box.has_style_class_name(`todo-${GLib.getenv('TODO_MD_TEST_THEME')}`),
        'The configured width or appearance is incorrect');
    await capture(menu.actor, 'missing');
    await openEditor(action('Add task'));
    assert(entryHasFocus(control(ext._management.actor, 'Task title')) &&
        control(ext._management.actor, 'Add to category: General')?.mapped,
    'First task did not open with General selected');
    await press(keyboard, Clutter.KEY_Escape);
    assert(!exists(defaultPath) && action('Add task').has_key_focus(),
        'Cancelling the first task created a file or lost focus');
    await openEditor(action('Create your first category'));
    await until(() => entryHasFocus(control(ext._management.actor, 'Category name')), 'Category focus was lost');
    await press(keyboard, Clutter.KEY_Escape);
    assert(!exists(defaultPath) && !ext._management.actor, 'Cancelling created the file');
    assert(action('Create your first category').has_key_focus(), 'Cancel did not return to the missing-file action');

    await openEditor(action('Create your first category'));
    const name = control(ext._management.actor, 'Category name');
    name.set_text('Local category');
    const external = '# External\r\n## Remote category\r\n- [ ] Remote task\r\n';
    write(external);
    click(ext._management.actor, 'Create');
    assert(read() === external && ext._management.actor, 'Creating the first category overwrote a competing file');
    await press(keyboard, Clutter.KEY_Escape);
    await until(() => ext._file.read().raw === external, 'The external file did not load');
    ext._loadTodo();
    ext._menu.refreshTodoMenu();
    assert(ext._file.pending && actors(content).some(actor => actor._todoIndex === 2) &&
        !hasText('Loading tasks…'), 'Refreshing an existing file cleared its task list');
    await waitFile();

    const createdPath = GLib.build_filenamev([home, 'created.md']);
    settings.set_string('todo-file-path', createdPath);
    await expect('Add your first task');
    await openEditor(action('Create your first category'));
    control(ext._management.actor, 'Category name').set_text('Inbox');
    assert(!exists(createdPath), 'Typing a category created the file');
    click(ext._management.actor, 'Create');
    await expect('No tasks yet');
    assert(read(createdPath) === '# TODO\n## Inbox\n', 'Saving did not create the expected todo file');

    const firstPath = GLib.build_filenamev([home, 'first.md']);
    settings.set_string('todo-file-path', firstPath);
    await expect('Add your first task');
    action('Add task').grab_key_focus();
    const ctrl = state => keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Control_L, state);
    const quickAdd = async () => {
        ctrl(Clutter.KeyState.PRESSED);
        try {
            await press(keyboard, Clutter.KEY_n);
        } finally {
            ctrl(Clutter.KeyState.RELEASED);
        }
    };
    await quickAdd();
    await until(() => ext._management.actor && entryHasFocus(control(ext._management.actor, 'Task title')),
        'Ctrl+N did not focus a new task');
    control(ext._management.actor, 'Task title').set_text('My first task');
    assert(!exists(firstPath), 'Typing created a file');
    await press(keyboard, Clutter.KEY_Return);
    await until(() => !ext._management.actor, 'Enter did not close the first task editor');
    await waitFile();
    assert(read(firstPath) === '# TODO\n## General\n- [ ] My first task\n',
        'Ctrl+N and Enter did not create the first task exactly once');

    const emptyPath = GLib.build_filenamev([home, 'empty.md']);
    write('# Tasks\n', emptyPath);
    settings.set_string('todo-file-path', emptyPath);
    assert(hasText('Loading tasks…') && !ext._sidebar.newCategoryButton.reactive,
        'First load offered category creation before reading');
    await expect('Add your first task');
    await capture(menu.actor, 'empty-file');
    await openEditor(action('Create your first category'));
    control(ext._management.actor, 'Category name').set_text('Work');
    click(ext._management.actor, 'Create');
    await expect('No tasks yet');
    assert(read(emptyPath) === '# Tasks\n## Work\n', 'Creating a category changed unexpected bytes');
    await capture(menu.actor, 'empty-category');
    await openEditor(action('Add task'));
    assert(entryHasFocus(control(ext._management.actor, 'Task title')), 'Add task did not focus the title');
    await press(keyboard, Clutter.KEY_Escape);
    assert(action('Add task').has_key_focus(), 'Cancel did not return to the empty-category action');
    await openEditor(action('Add task'));
    const title = control(ext._management.actor, 'Task title');
    title.set_text('Pending title');
    click(sidebar, 'View: Daily');
    await expect('No matching tasks');
    await capture(menu.actor, 'empty-filter');
    await keyActivate(action('Show all tasks'));
    await expect('No tasks yet');
    assert(control(sidebar, 'All tasks').has_key_focus(), 'Show all tasks lost navigation focus');

    blocked.make_directory(null);
    settings.set_string('todo-file-path', blockedPath);
    await expect('Could not read the todo file');
    await capture(menu.actor, 'unreadable');
    assert(!ext._sidebar.newCategoryButton.reactive && !action('Create your first category'),
        'An unreadable file offered a write action');
    click(sidebar, 'View: Daily');
    await expect('Could not read the todo file');
    const prefs = ext._menu._onPreferences;
    let prefsOpened = false;
    ext._menu._onPreferences = () => { prefsOpened = true; };
    action('Retry').grab_key_focus();
    await press(keyboard, Clutter.KEY_Tab);
    assert(action('Open Preferences').has_key_focus(), 'Tab did not reach Open Preferences');
    await press(keyboard, Clutter.KEY_Return);
    ext._menu._onPreferences = prefs;
    assert(prefsOpened && !menu.isOpen, 'Preferences action did not leave the task panel');
    menu.open(false);
    await expect('Could not read the todo file');

    await keyActivate(action('Retry'));
    await expect('Could not read the todo file');
    assert(control(sidebar, 'View: Daily').has_key_focus(),
        'Retry with a persistent error lost focus');
    blocked.delete(null);
    write('# Recovered\n## Inbox\n- [ ] Recovered task\n', blockedPath);
    await keyActivate(action('Retry'));
    await waitFile();
    await expect('No matching tasks');
    await keyActivate(action('Show all tasks'));
    await until(() => actors(content).some(actor => actor._todoIndex === 2),
        'Retry did not restore the recovered task');
    assert(control(sidebar, 'All tasks').has_key_focus(), 'Recovery lost navigation focus');
    assert(control(menu.box, 'Resume draft')?.reactive, 'Resume draft is unavailable');
    await quickAdd();
    await until(() => ext._management.actor?.mapped, 'Ctrl+N did not reopen the draft');
    assert(control(ext._management.actor, 'Task title').get_text() === 'Pending title' &&
        !read(blockedPath).includes('Pending title'), 'Read error or retry lost or wrote the draft');

    menu.close(false);
    menu.open(false);
    await waitFile();
    await openEditor(control(menu.box, 'Resume draft'));
    assert(control(ext._management.actor, 'Task title').get_text() === 'Pending title' &&
        !read(blockedPath).includes('Pending title'), 'The keyboard resume button lost or wrote the draft');

    console.log('PHASE18_STATES_OK');
}

export const {init, run} = automation(testStates);
