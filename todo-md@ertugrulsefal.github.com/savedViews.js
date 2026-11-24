import GLib from 'gi://GLib';

import * as Storage from './storage.js';
import {getRepeatScheduleError, parseRepeat} from './repeat.js';

export const SAVED_VIEWS_KEY = 'saved-views';
export const SAVED_VIEW_DEFAULTS = Object.freeze({
    categories: Object.freeze([]),
    repeat: 'any',
    star: 'any',
    completion: 'any',
    starredFirst: false,
    sort: 'file',
});

const VIEW_LIST_TYPE = 'a(ssassssbs)';

function hasValidOptions(view) {
    return Array.isArray(view.categories)
        && view.categories.every(name => typeof name === 'string' && !name.includes('\0'))
        && ['any', 'daily', 'repeating', 'non-repeating'].includes(view.repeat)
        && ['any', 'starred', 'unstarred'].includes(view.star)
        && ['any', 'open', 'completed'].includes(view.completion)
        && typeof view.starredFirst === 'boolean'
        && ['file', 'due-asc', 'due-desc'].includes(view.sort);
}

export function readSavedViews(settings) {
    const tuples = settings.get_value(SAVED_VIEWS_KEY).recursiveUnpack();
    const views = [];
    for (const [id, name, categories, repeat, star, completion, starredFirst, sort] of tuples) {
        const view = {id, name: name.trim(), categories, repeat, star, completion, starredFirst, sort};
        if (id && view.name && hasValidOptions(view)
            && !views.some(other => other.id === id || other.name === view.name)) {
            views.push(view);
        }
    }
    return views;
}

function writeSavedViews(settings, views) {
    const tuples = views.map(({id, name, categories, repeat, star, completion, starredFirst, sort}) =>
        [id, name, categories, repeat, star, completion, starredFirst, sort]);
    return settings.set_value(SAVED_VIEWS_KEY, new GLib.Variant(VIEW_LIST_TYPE, tuples));
}

export function saveSavedView(settings, draft) {
    const views = readSavedViews(settings);
    const name = typeof draft.name === 'string' ? draft.name.trim() : '';
    if (!name || name.includes('\0')) {
        return {view: null, error: 'Enter a view name.'};
    }
    if (views.some(view => view.name === name && view.id !== draft.id)) {
        return {view: null, error: 'A saved view already uses that name.'};
    }
    if (!hasValidOptions(draft)) {
        return {view: null, error: 'Choose valid view filters and sorting.'};
    }
    const index = views.findIndex(view => view.id === draft.id);
    if ((draft.id ?? null) !== null && index === -1) {
        return {view: null, error: 'This saved view no longer exists.'};
    }
    let id = draft.id ?? GLib.uuid_string_random();
    while (index === -1 && views.some(view => view.id === id)) {
        id = GLib.uuid_string_random();
    }
    const {categories, repeat, star, completion, starredFirst, sort} = draft;
    const view = {id, name, categories: [...new Set(categories)], repeat, star, completion, starredFirst, sort};
    views[index === -1 ? views.length : index] = view;
    if (!writeSavedViews(settings, views)) {
        return {view: null, error: 'Could not save the view.'};
    }
    return {view, error: null};
}

export function deleteSavedView(settings, id) {
    const views = readSavedViews(settings);
    const kept = views.filter(view => view.id !== id);
    return kept.length < views.length && writeSavedViews(settings, kept);
}

export function renameSavedViewCategory(settings, oldName, newName) {
    const views = readSavedViews(settings);
    if (oldName === newName || !views.some(view => view.categories.includes(oldName))) {
        return true;
    }
    const updated = views.map(view => ({
        ...view,
        categories: [...new Set(view.categories.map(name => name === oldName ? newName : name))],
    }));
    return writeSavedViews(settings, updated);
}

function matchesRepeat(raw, filter) {
    if (filter === 'any') {
        return true;
    }
    const rule = Storage.getTaskTag(raw, 'repeat', parseRepeat);
    if (filter === 'non-repeating') {
        return rule.status === 'absent';
    }
    return rule.status === 'valid' && getRepeatScheduleError(raw, rule) === null
        && (filter === 'repeating' || (rule.interval === 1 && rule.unit === 'd'));
}

export function selectSavedViewTasks(sections, view) {
    const categories = new Set(view.categories);
    const byDue = view.sort !== 'file';
    const rows = [];
    for (const {name: categoryName, tasks} of sections) {
        if (categories.size && !categories.has(categoryName)) {
            continue;
        }
        for (const task of tasks) {
            if (view.completion !== 'any' && task.done !== (view.completion === 'completed')) {
                continue;
            }
            const starred = Storage.getTaskStarred(task.raw).status === 'valid';
            if (view.star !== 'any' && starred !== (view.star === 'starred')) {
                continue;
            }
            if (!matchesRepeat(task.raw, view.repeat)) {
                continue;
            }
            const due = byDue ? Storage.getTaskDue(task.raw) : null;
            const deadline = due?.status === 'valid' ? `${due.date} ${due.time ?? '00:00'}` : null;
            rows.push({task, categoryName, starred, deadline});
        }
    }
    rows.sort((a, b) => {
        if ((a.deadline === null) !== (b.deadline === null)) {
            return a.deadline === null ? 1 : -1;
        }
        if (view.starredFirst && a.starred !== b.starred) {
            return a.starred ? -1 : 1;
        }
        if (a.deadline !== b.deadline) {
            return (a.deadline < b.deadline ? -1 : 1) * (view.sort === 'due-asc' ? 1 : -1);
        }
        return a.task.index - b.task.index;
    });
    return rows.map(({task, categoryName}) => ({task, categoryName}));
}
