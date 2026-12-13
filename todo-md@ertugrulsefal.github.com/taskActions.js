import * as Storage from './storage.js';
import {makeTaskEditor} from './taskEditor.js';
import {makeDraft, draftIsDirty, taskDraftText} from './taskDraft.js';
import {toggleScheduledTask} from './repeat.js';

const SNAPSHOT_ERROR = 'The todo file changed. Your draft is still here, but it can no longer be saved as opened.';

export class TaskActions {
    constructor(ext) {
        this._ext = ext;
        this._draft = null;
    }

    get hasDraft() {
        return this._draft !== null;
    }

    pauseDraft() {
        if (this._draft && !draftIsDirty(this._draft)) {
            this._draft = null;
        }
    }

    openAdd(category, snapshot, fromStatus = false) {
        if (!this._ext._management.actor && (snapshot.ok || snapshot.missing || this._draft)) {
            if (!this._draft && category === null) {
                const sections = Storage.renderSections(Storage.parseDocument(snapshot.raw));
                if (sections.length === 1) {
                    category = sections[0].name;
                }
            }
            this._draft ??= makeDraft(null, category, snapshot);
            this._openDraft(false, fromStatus);
        }
    }

    startEditing(task, snapshot) {
        this.startTagEditing(task, snapshot);
    }

    startTagEditing(task, snapshot, key, fromMenu = false) {
        const current = this._ext._file.read();
        if (this._ext._management.actor || !current.ok ||
            current.raw !== snapshot.raw || current.epoch !== snapshot.epoch) {
            return;
        }
        const destination = Storage.renderSections(Storage.parseDocument(snapshot.raw))
            .find(({tasks}) => tasks.some(({index}) => index === task.index))?.name;
        const anotherTask = this._draft && (!this._draft.task ||
            this._draft.task.index !== task.index || this._draft.task.raw !== task.raw ||
            this._draft.snapshot.raw !== snapshot.raw || this._draft.snapshot.epoch !== snapshot.epoch);
        this._draft ??= makeDraft(task, destination, snapshot, fromMenu ? undefined : key);
        if (key && !anotherTask) {
            this._draft.section = key;
        }
        this._openDraft(!!anotherTask);
    }

    _openDraft(anotherTask, fromStatus = false) {
        const draft = this._draft;
        const current = this._ext._file.read();
        const categories = Storage.renderSections(Storage.parseDocument(draft.snapshot.raw))
            .map(({name}) => name);
        const origin = draft.task ? {task: draft.task, key: draft.focusKey} : {add: true, fromStatus};
        const editor = makeTaskEditor(draft, categories, anotherTask
            ? 'Finish or discard this draft before opening another task.'
            : current.raw !== draft.snapshot.raw || current.epoch !== draft.snapshot.epoch
                ? SNAPSHOT_ERROR : null);
        this._ext._management.open({
            ...editor, origin, title: draft.task
                ? `Edit task · ${draft.category || 'Unnamed category'}` : 'New task',
            saveLabel: draft.task ? 'Save changes' : 'Add task',
            isDirty: () => draftIsDirty(draft),
            taskDraft: {
                escape: editor.escape,
                closeCalendar: editor.closeCalendar,
                onCalendarState: editor.onCalendarState,
                focus: editor.focus,
                pause: () => this.pauseDraft(),
                discard: () => { this._draft = null; },
            },
            save: () => this._saveDraft(draft, categories, origin),
        });
    }

    _saveDraft(draft, categories, origin) {
        const {task, snapshot, category} = draft;
        if (!task && !categories.includes(category)) {
            return {error: 'Choose where to add the task.', field: 'category'};
        }
        const result = taskDraftText(draft);
        if (result.error) {
            return result;
        }
        const updated = task
            ? Storage.replaceTaskText(snapshot.raw, task.index, task.raw, result.raw)
            : Storage.addTask(snapshot.raw, result.raw, category);
        const status = this._ext._file.commitDraft(updated, snapshot, {whileRefreshing: true});
        if (status !== 'saved') {
            return {error: {
                conflict: SNAPSHOT_ERROR,
                pending: 'The todo file is loading. Try saving again.',
            }[status] ?? 'Could not save the todo file. Your draft is still here.'};
        }
        this._draft = null;
        const saved = task && Storage.splitLines(this._ext._file.read().raw).tasks
            .find(item => item.index === task.index);
        return {returnTo: {focus: saved
            ? {task: {index: task.index, raw: saved.text}, key: origin.key}
            : origin}};
    }

    toggleTask(task, snapshot) {
        const updated = toggleScheduledTask(snapshot.raw, task.index);
        if (updated === snapshot.raw) {
            const start = Storage.getTaskStart(task.raw);
            this._ext._menu.showNotice(Storage.isBeforeTaskStart(task.raw)
                ? `This task starts on ${start.date}. Change the start date to complete it now.`
                : 'Check the repeat rule and dates before completing this task.');
            return;
        }
        this._apply(updated, snapshot, task.index);
    }

    toggleTaskStar(task, snapshot) {
        this._apply(Storage.toggleTaskStar(snapshot.raw, task.index, task.raw), snapshot, task.index);
    }

    deleteTask(index, snapshot) {
        this._apply(Storage.deleteTask(snapshot.raw, index) || '\n', snapshot, index, true);
    }

    _apply(updated, snapshot, index, removed = false) {
        const status = this._ext._file.commitDraft(updated, snapshot, {whileRefreshing: true});
        const menu = this._ext._menu;
        if (status === 'saved') {
            menu.showNotice('');
            menu.refreshAfterAction(index, removed);
        } else if (status === 'conflict') {
            menu.showNotice('The file changed. Check the updated list and try again.');
            this._ext._loadTodo();
        } else {
            menu.showNotice(status === 'pending' ? 'Still loading tasks. Try again.'
                : 'Could not save changes. Check that you can write to the file.');
        }
    }
}
