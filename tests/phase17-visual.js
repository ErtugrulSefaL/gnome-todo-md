import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

import {UUID, actors, assert, automation, click, control, read, smoke, until} from './saved-views-shell.js';

async function capture(actor, basename) {
    await sleep(160);
    const [actorX, actorY] = actor.get_transformed_position();
    const [actorWidth, actorHeight] = actor.get_transformed_size();
    const x = Math.max(0, Math.floor(actorX));
    const y = Math.max(0, Math.floor(actorY));
    const width = Math.min(global.screen_width - x, Math.ceil(actorX + actorWidth) - x);
    const height = Math.min(global.screen_height - y, Math.ceil(actorY + actorHeight) - y);
    assert(width > 0 && height > 0, 'The panel has no visible capture area');
    const path = GLib.build_filenamev([GLib.getenv('TODO_MD_CAPTURE_DIR'), `${basename}.png`]);
    const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null);
    try {
        await new Shell.Screenshot().screenshot_area(x, y, width, height, stream);
    } finally {
        stream.close(null);
    }
}

async function testVisual() {
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj?._indicator,
        'The installed candidate did not enable');
    const ext = Main.extensionManager.lookup(UUID).stateObj;
    await until(() => !ext._file.pending && ext._file.read().raw === read(),
        'The candidate did not load the isolated fixture');
    await smoke();
    const menu = ext._indicator.menu;
    menu.open(false);
    await until(() => menu.isOpen && ext._sidebar && menu.actor.get_width() > 0,
        'The candidate panel did not open');
    ext._settings.set_value('category-colors', GLib.Variant.new('a{ss}',
        {Work: '#33d17a', Home: '#f6d32d', Outside: '#234578'}));
    await capture(menu.actor, 'all');
    const rail = ext._sidebar.scroller;
    assert(rail.mapped && ext._menu._taskArea.mapped, 'The sidebar and task area must both be visible');
    click(rail, 'Category: Home');
    await capture(menu.actor, 'home');
    click(rail, 'Category: Work');
    await capture(menu.actor, 'category');
    const firstTask = actors(ext._contentSection.actor).find(actor => actor._todoIndex !== undefined);
    click(firstTask, 'Task actions');
    await capture(menu.actor, 'task-actions');
    click(menu.box, 'Edit Task');
    await capture(menu.actor, 'task-form');
    ext._management.close();
    const taskWithReminder = actors(ext._contentSection.actor)
        .find(actor => actor._todoIndex !== undefined && control(actor, /^Edit reminders:/));
    click(taskWithReminder, /^Edit reminders:/);
    await capture(menu.actor, 'tag-form');
    ext._management.close();
    click(rail, 'Actions for Work');
    control(ext._management.actor, 'Delete').add_style_pseudo_class('hover');
    await capture(menu.actor, 'category-form');
    ext._management.close();
    click(rail, 'View: Daily');
    await capture(menu.actor, 'filters');
    click(rail, 'New filter');
    await capture(menu.actor, 'filter-form');
    console.log('PHASE17_VISUAL_CAPTURED');
}

export const {init, run} = automation(testVisual);
