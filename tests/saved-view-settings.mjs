import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {
    SAVED_VIEW_DEFAULTS, deleteSavedView, readSavedViews, renameSavedViewCategory, saveSavedView,
    selectSavedViewTasks,
} from '../todo-md@ertugrulsefal.github.com/savedViews.js';
import * as Storage from '../todo-md@ertugrulsefal.github.com/storage.js';

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

assert(GLib.getenv('GSETTINGS_BACKEND') === 'memory', 'Run with tests/saved-views.sh model');
const schemaId = 'org.gnome.shell.extensions.todo-md';
const settings = new Gio.Settings({schema_id: schemaId});
const reader = new Gio.Settings({schema_id: schemaId});
const path = GLib.build_filenamev([GLib.get_home_dir(), 'todo.md']);
const readFixture = () => Gio.File.new_for_path(path).load_contents(null)[1];
const original = readFixture();
assert(readSavedViews(settings).length === 0, 'The schema should start with no saved views');

const dailyDraft = {
    ...SAVED_VIEW_DEFAULTS,
    name: '  Daily ',
    repeat: 'daily',
    starredFirst: true,
    sort: 'due-desc',
};
const importantDraft = {
    ...SAVED_VIEW_DEFAULTS,
    name: 'önemli!!!',
    categories: ['Work', 'Home', 'Work'],
    star: 'starred',
    completion: 'open',
};
const daily = saveSavedView(settings, dailyDraft);
const important = saveSavedView(settings, importantDraft);
assert(!daily.error && !important.error, 'Both views should save to GSettings');
assert(daily.view.id !== important.view.id, 'Each view should have its own stable identity');
const [savedDaily, savedImportant] = readSavedViews(reader);
assert(savedDaily.id === daily.view.id && savedDaily.name === 'Daily'
    && savedDaily.repeat === 'daily' && savedDaily.starredFirst && savedDaily.sort === 'due-desc',
    'The first view should round-trip with trimmed name, repeat and sorting');
assert(savedImportant.id === important.view.id && savedImportant.name === 'önemli!!!'
    && String(savedImportant.categories) === 'Work,Home'
    && savedImportant.star === 'starred' && savedImportant.completion === 'open',
    'The second view should round-trip with its Unicode name and all selected filters');

assert(saveSavedView(settings, {...dailyDraft, name: ' '}).error, 'Reject blank view names');
assert(saveSavedView(settings, dailyDraft).error, 'Reject duplicate view names');
assert(saveSavedView(settings, {...dailyDraft, name: 'Bad', sort: 'invalid'}).error,
    'Reject unknown sort modes');
assert(saveSavedView(settings, {...dailyDraft, name: 'Gone', id: 'missing'}).error,
    'Reject an edit to a deleted or missing view');
const edit = saveSavedView(settings, {...savedDaily, name: 'Günlük'});
assert(!edit.error && edit.view.id === savedDaily.id && readSavedViews(reader)[0].name === 'Günlük',
    'Editing a view should keep its ID and position');
assert(renameSavedViewCategory(settings, 'Work', 'Home')
    && String(readSavedViews(reader)[1].categories) === 'Home',
    'A category rename should combine selections that now refer to the same name');

const document = Storage.parseDocument(new TextDecoder().decode(original));
const visible = selectSavedViewTasks(Storage.renderSections(document), readSavedViews(reader)[0]);
assert(visible.length === 1 && visible[0].categoryName === 'Work',
    'The persisted filter should select the fixture task before the unrelated view is deleted');
assert(deleteSavedView(settings, savedImportant.id) && !deleteSavedView(settings, savedImportant.id)
    && readSavedViews(reader).map(view => view.id).join() === savedDaily.id,
    'Deleting one view should preserve the other');
const current = readFixture();
assert(original.length === current.length && original.every((byte, index) => byte === current[index]),
    'Saving, editing, filtering and deleting views should leave the fixture bytes untouched');

print('SAVED_VIEWS_MODEL_OK');
