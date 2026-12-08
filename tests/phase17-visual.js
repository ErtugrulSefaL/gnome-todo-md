import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

import {UUID, assert, click, control, read, smoke, until} from './saved-views-shell.js';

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

export async function run() {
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
    await capture(menu.actor, 'all');
    const sidebar = ext._sidebar;
    const navigation = control(menu.box, 'Navigation');
    if (navigation.mapped) {
        click(menu.box, 'Navigation');
    }
    click(sidebar.scroller, 'Category: Work');
    if (navigation.mapped) {
        click(menu.box, 'Navigation');
    }
    await capture(menu.actor, 'category');
    click(sidebar.scroller, 'View: Daily');
    if (navigation.mapped) {
        click(menu.box, 'Navigation');
    }
    await capture(menu.actor, 'filters');
    console.log('PHASE17_VISUAL_CAPTURED');
}
