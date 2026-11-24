import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {UUID, actors, assert, click, control, entryHasFocus, press, read, smoke, until, write} from './saved-views-shell.js';

let testRun;

async function testPanel() {
    const initial = read();
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj?._indicator,
        'The packaged extension did not load');
    const ext = Main.extensionManager.lookup(UUID).stateObj;
    await until(() => ext._file.read().raw === initial && !ext._file.pending,
        'The packaged extension did not read the isolated Markdown');
    await smoke();
    const menu = ext._indicator.menu;
    menu.open(false);
    await until(() => menu.isOpen && !ext._file.pending, 'The panel did not open');
    const content = ext._contentSection.actor;
    const rail = ext._tabBar.tabsBox;
    const names = () => rail.get_children().filter(actor => actor instanceof St.Button)
        .map(tab => tab.accessible_name).join('|');
    const rows = () => actors(content).filter(actor => actor._todoIndex !== undefined);
    const settings = () => ext._settings.get_value('saved-views').recursiveUnpack();
    const viewsButton = control(menu.box, 'Views');
    const keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    assert(names() === 'All tasks|Category: Work|Category: Home|Category: Outside' &&
        rail.get_children().every(actor => actor instanceof St.Button) &&
        settings().length === 0, 'The fresh profile showed a preset or changed category order');
    assert(control(menu.box, 'New category')?.mapped, 'The category button is no longer available');

    viewsButton.grab_key_focus();
    await press(keyboard, Clutter.KEY_Return);
    assert(control(content, 'New view…')?.has_key_focus(), 'Keyboard Views did not focus its first action');
    click(content, 'New view…');
    const name = control(content, 'View name');
    assert(entryHasFocus(name), 'The view editor did not focus the name');
    name.set_text('   önemli!!!   ');
    click(content, /^Categories:/);
    click(content, 'Category: Work');
    click(content, 'Category: Home');
    click(content, /^Repeat filter:/);
    click(content, 'Repeat: Every day');
    click(content, /^Star filter:/);
    click(content, 'Star: Starred');
    click(content, /^Completion filter:/);
    click(content, 'Completion: Open');
    click(content, /^Sort order:/);
    click(content, 'Sort: Due date ascending');
    click(content, 'Starred first');
    name.grab_key_focus();
    await press(keyboard, Clutter.KEY_Return);
    assert(names() === 'All tasks|Category: Work|Category: Home|Category: Outside|View: önemli!!!' &&
        control(rail, 'View: önemli!!!')?.has_key_focus(), 'Create did not focus the new saved tab');
    assert(rows().map(row => row._todoIndex).join() === '4,2' && read() === initial &&
        !control(content, 'Reorder task') && !control(content, 'Add task') &&
        actors(rows()[0]).some(actor => actor.text === 'Category: Home'),
    'The flat view lost order, source category or file integrity');
    assert(settings().length === 1 && settings()[0].slice(1).join('|') ===
        'önemli!!!|Work,Home|daily|starred|open|true|due-asc', 'The editor did not store all filter controls');
    const savedTab = control(rail, 'View: önemli!!!');
    const categoryTab = control(rail, 'Category: Outside');
    const separator = rail.get_children().find(actor => !(actor instanceof St.Button));
    assert(savedTab.get_child() instanceof St.Label && savedTab.get_child().text === 'önemli!!!' &&
        savedTab.get_height() === categoryTab.get_height() && separator &&
        !separator.reactive && !separator.can_focus && separator.get_width() === 1 &&
        separator.get_next_sibling() === savedTab,
    'The saved tab was not label-only at category height with a plain group separator');
    const [separatorX, separatorY] = separator.get_transformed_position();
    const [savedX, savedY] = savedTab.get_transformed_position();
    const tabY = savedY + savedTab.get_height() / 2;
    assert(ext._dnd.categorySlotAt(separatorX + 0.5, separatorY + 1) === 3 &&
        ext._dnd.categorySlotAt(savedX + 1, tabY) === null,
    'The separator blocked the final category drop slot or the saved tab accepted it');
    console.log('Saved views test: created and selected a Unicode view through the panel');

    click(menu.box, 'Views');
    click(content, 'Edit view: önemli!!!');
    const draft = control(content, 'View name');
    assert(draft.get_text() === 'önemli!!!', 'Edit did not prefill the view name');
    draft.set_text('Draft survives');
    const externalTask = initial.replace('Outside first', 'Outside changed');
    write(externalTask);
    await until(() => ext._file.read().raw === externalTask && !ext._file.pending,
        'The external task change did not refresh the file');
    assert(control(content, 'View name') === draft && entryHasFocus(draft) && draft.get_text() === 'Draft survives',
        'External task changes discarded or unfocused the view editor');
    click(content, 'Cancel');
    assert(settings()[0][1] === 'önemli!!!' && viewsButton.has_key_focus(),
        'Cancelling a draft changed the view or lost toolbar focus');
    click(menu.box, 'Views');
    click(content, 'Edit view: önemli!!!');
    control(content, 'View name').set_text('önemli!!! updated');
    click(content, 'Save view');
    assert(settings().length === 1 && names().endsWith('|View: önemli!!! updated'),
        'Editing did not update the existing tab');

    click(rail, 'Category: Work');
    assert(control(content, 'Reorder task')?.mapped, 'The category lost its existing reorder control');
    click(content, 'Actions for Work');
    const rename = actors(content).find(actor => actor.label?.text === 'Rename');
    assert(rename?.mapped, 'The category action menu had no Rename command');
    rename.activate(null);
    const renameEntry = actors(content).find(actor => actor instanceof St.Entry && actor.get_text() === 'Work');
    assert(entryHasFocus(renameEntry), 'Category rename did not focus the Markdown category name');
    renameEntry.set_text('Office');
    await press(keyboard, Clutter.KEY_Return);
    assert(read() === externalTask.replace('## Work\n', '## Office\n') &&
        settings()[0][2].join() === 'Office,Home', 'Panel category rename did not migrate the filter');

    click(rail, 'View: önemli!!! updated');
    const externalRename = read().replace('## Home\n', '## Renamed outside\n');
    write(externalRename);
    await until(() => rows().length === 1 && rows()[0]._todoCategory === 'Office',
        'External category rename silently broadened the filter');
    click(menu.box, 'Views');
    click(content, 'Edit view: önemli!!! updated');
    click(content, /^Categories:/);
    assert(control(content, 'Category: Home (Missing)')?.checked,
        'The missing category did not remain checked in the draft');
    click(content, 'Cancel');

    const removed = externalRename.replace(/## Office\n[^\n]+\n/, '');
    write(removed);
    await until(() => actors(content).some(actor => actor.text === 'No matching tasks'),
        'Losing every selected category widened the filter');
    assert(settings()[0][2].join() === 'Office,Home', 'The missing names were removed from the stored filter');
    click(menu.box, 'Views');
    click(content, 'Delete view: önemli!!! updated');
    assert(control(content, 'Cancel')?.has_key_focus(), 'Delete confirmation focused the destructive choice');
    click(content, 'Cancel');
    assert(settings().length === 1, 'Cancelling the confirmation deleted a view');
    click(rail, 'Category: Outside');
    click(menu.box, 'Views');
    assert(control(content, 'Edit view: önemli!!! updated') &&
        control(content, 'Delete view: önemli!!! updated'),
    'The manager hid view actions behind an active saved tab');
    click(content, 'New view…');
    control(content, 'View name').set_text('Daily');
    click(content, 'Save view');
    assert(control(rail, 'View: Daily').checked && settings().length === 2,
        'Creating Daily did not select the new saved view');
    click(menu.box, 'Views');
    const importantEdit = control(content, 'Edit view: önemli!!! updated');
    assert(importantEdit?.mapped && control(content, 'Edit view: Daily')?.mapped &&
        actors(content).some(actor => actor.text === 'önemli!!! updated') &&
        actors(content).some(actor => actor.text === 'Daily'),
    'The manager did not display a labeled editable row for each view');
    importantEdit.grab_key_focus();
    const externalEdit = settings();
    externalEdit[0][1] = 'Important external';
    ext._settings.set_value('saved-views', new GLib.Variant('a(ssassssbs)', externalEdit));
    assert(control(content, 'Edit view: Important external')?.has_key_focus() &&
        !control(content, 'Edit view: önemli!!! updated') && control(rail, 'View: Daily').checked,
    'The open manager did not update its list and preserve row focus on a settings change');
    click(content, 'Edit view: Important external');
    control(content, 'View name').set_text('önemli!!!');
    click(content, 'Save view');
    assert(control(rail, 'View: Daily').checked && settings()[0][1] === 'önemli!!!' &&
        viewsButton.has_key_focus(), 'Editing an inactive view displaced Daily');
    click(menu.box, 'Views');
    click(content, 'Delete view: önemli!!!');
    click(content, 'Delete view');
    assert(control(rail, 'View: Daily').checked && settings().length === 1 &&
        !control(rail, 'View: önemli!!!') && viewsButton.has_key_focus(),
    'Deleting an inactive view displaced Daily');
    click(menu.box, 'Views');
    click(content, 'Delete view: Daily');
    click(content, 'Delete view');
    assert(settings().length === 0 && control(rail, 'All tasks')?.has_key_focus() && menu.isOpen &&
        names() === 'All tasks|Category: Renamed outside|Category: Outside' && read() === removed,
    'Deleting the view failed to return focus to All or changed Markdown');
    console.log('Saved views test: group separator, all-view manager, category rename and active selection passed');
}

export function init() {
    testRun = testPanel().then(() => {
        console.log('SAVED_VIEWS_PANEL_OK');
        global.context.terminate();
    }).catch(error => {
        logError(error, 'Todo MD saved views panel test failed');
        global.context.terminate();
    });
}

export async function run() {
    await testRun;
}
