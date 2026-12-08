import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

import {setVerticalOrientation} from './compat.js';
import * as Storage from './storage.js';

export function makeIconButton(accessibleName, iconName, activate) {
    const button = new St.Button({
        style_class: 'todo-icon-button button',
        accessible_name: accessibleName,
        can_focus: true,
        y_align: Clutter.ActorAlign.CENTER,
        child: new St.Icon({
            icon_name: iconName,
            style_class: 'system-status-icon',
        }),
    });
    button.connect('clicked', activate);
    return button;
}

function makeSidebarColumn() {
    const box = new St.BoxLayout({x_expand: true});
    setVerticalOrientation(box, Clutter.Orientation.VERTICAL);
    return box;
}

export class Sidebar {
    constructor({onNewCategory, onNewFilter, onVisibility, drag}) {
        this._onVisibility = onVisibility;
        this._drag = drag;
        this._narrow = false;
        this._open = false;
        this.bar = makeSidebarColumn();
        this.bar.set_style_class_name('todo-sidebar');
        this.bar.set_x_expand(false);
        this.scroller = new St.ScrollView({
            x_expand: true,
            y_expand: true,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            hscrollbar_policy: St.PolicyType.NEVER,
            clip_to_allocation: true,
        });
        this.list = makeSidebarColumn();
        this.scroller.add_child(this.list);
        this.bar.add_child(this.scroller);

        const allRow = new St.BoxLayout();
        this.list.add_child(allRow);
        this._allButton = this._addChoice(allRow, 'All', 'All tasks', () => this._callbacks.onSelect(null));
        this.list.add_child(new St.Widget({style_class: 'todo-sidebar-divider',
            reactive: false, can_focus: false}));
        this.newCategoryButton = makeIconButton('New category', 'list-add-symbolic', onNewCategory);
        const categories = new St.Label({
            text: 'Categories',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        categories.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        this._addHeading(categories, this.newCategoryButton);
        this.categoryList = makeSidebarColumn();
        this.list.add_child(this.categoryList);
        this.list.add_child(new St.Widget({style_class: 'todo-sidebar-divider',
            reactive: false, can_focus: false}));

        this._filterLabel = new St.Label({text: '▾ Filters', x_align: Clutter.ActorAlign.START,
            x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this.filterToggle = new St.Button({
            child: this._filterLabel,
            accessible_name: 'Filters',
            can_focus: true,
            x_expand: true,
            style_class: 'todo-sidebar-filter-toggle button',
        });
        this.filterList = makeSidebarColumn();
        this.filterToggle.connect('clicked', () => this._showFilters(!this.filterList.visible));
        this.newFilterButton = makeIconButton('New filter', 'list-add-symbolic', onNewFilter);
        this._addHeading(this.filterToggle, this.newFilterButton);
        this.list.add_child(this.filterList);
        this.toggleButton = makeIconButton('Navigation', 'open-menu-symbolic', () => this.toggle());
        this._trackFocus(this.filterToggle);
        this._trackFocus(this.newCategoryButton);
        this._trackFocus(this.newFilterButton);

        // The Shell walks up the picked actor tree to the category list's drop delegate.
        this.categoryList._delegate = {acceptDrop: () => this._drag.onDrop() === true};
        this.scroller._delegate = {acceptDrop: () => this._drag.onDrop() === true};
    }

    setSize(width, maxHeight) {
        const narrow = width < 470;
        if (narrow !== this._narrow) {
            this._open = false;
        }
        this._narrow = narrow;
        this.bar.set_x_expand(narrow);
        this.bar.set_style(narrow ? '' : 'width: 138px; max-width: 138px;');
        this.scroller.set_style(`max-height: ${maxHeight}px;`);
        this.toggleButton.visible = narrow;
        this._updateVisibility();
    }

    toggle() {
        this._open = !this._open;
        this._updateVisibility();
        this.focusSelection();
    }

    closeNarrow() {
        if (this._open) {
            this._open = false;
            this._updateVisibility();
        }
    }

    _updateVisibility() {
        this.bar.visible = !this._narrow || this._open;
        this._onVisibility(!this._narrow || !this._open);
    }

    _addHeading(label, action) {
        const heading = new St.BoxLayout({style_class: 'todo-sidebar-heading'});
        heading.add_child(label);
        heading.add_child(action);
        this.list.add_child(heading);
    }

    _showFilters(visible) {
        this.filterList.visible = visible;
        this._filterLabel.text = visible ? '▾ Filters' : '▸ Filters';
        this.filterToggle.accessible_name = visible ? 'Filters' : 'Filters (collapsed)';
    }

    refill({sections, colors, category, filters, filterId, onSelect, onCategoryActions,
        onCategoryContext, onFilter, onFilterActions, editing, managementOpen}) {
        this._callbacks = {onSelect, onCategoryActions, onCategoryContext, onFilter, onFilterActions};
        const focused = global.stage.get_key_focus();
        if (this._filterId !== filterId && filterId !== null) {
            this._showFilters(true);
        }
        this._filterId = filterId;

        const rowStructure = JSON.stringify([
            sections.map(({name}) => name),
            filters.map(({id, name}) => [id, name]),
        ]);
        const rebuild = rowStructure !== this._rowStructure;
        const focusWillBeReplaced = rebuild && focused
            && (this.categoryList.contains(focused) || this.filterList.contains(focused));
        const focusedName = focusWillBeReplaced ? focused.accessible_name : null;
        if (rebuild) {
            this._rebuildRows(sections, filters);
            this._rowStructure = rowStructure;
        }
        this._managementOpen = managementOpen;
        for (const button of this.categoryButtons) {
            button.set_style(Storage.categoryColorCss(button._todoCategoryName, colors));
            button._todoDragGesture?.set_enabled(!managementOpen);
        }
        const editingButton = editing?.category !== undefined
            ? this.categoryButtons.find(button => button._todoCategoryName === editing.category)
            : this._filterButtons[filters.findIndex(({id}) => id === editing?.filter)];
        this._updateEditingBadge(editingButton);

        if (filterId !== null) {
            const index = filters.findIndex(({id}) => id === filterId);
            const button = this._filterButtons[index];
            this._updateSelection(button, `Actions for filter: ${filters[index]?.name}`,
                () => this._callbacks.onFilterActions());
        } else if (category === null) {
            this._updateSelection(this._allButton);
        } else {
            const button = this.categoryButtons.find(item => item._todoCategoryName === category);
            this._updateSelection(button, `Actions for ${category || 'Unnamed category'}`,
                () => this._callbacks.onCategoryActions(category));
        }

        if (focusWillBeReplaced && this.bar.visible) {
            const replacement = [...this.categoryButtons, ...this._filterButtons, this.actionButton]
                .find(button => button?.accessible_name === focusedName);
            if (replacement) {
                replacement.grab_key_focus();
            } else {
                this.focusSelection();
            }
        }
    }

    _rebuildRows(sections, filters) {
        this._editingBadge = null;
        this.categoryList.destroy_all_children();
        this.filterList.destroy_all_children();
        this.categoryButtons = [];
        this._filterButtons = [];
        if (this.activeButton !== this._allButton) {
            this.activeButton = null;
        }
        this.actionButton = null;
        for (const [index, {name}] of sections.entries()) {
            const label = name || 'Unnamed category';
            const row = this._addRow(this.categoryList);
            const button = this._addChoice(row, label, `Category: ${label}`, () => this._callbacks.onSelect(name));
            button._todoCategoryName = name;
            this.categoryButtons.push(button);
            button.connect('button-press-event', (_actor, event) => {
                if (event.get_button() !== 3) {
                    return Clutter.EVENT_PROPAGATE;
                }
                this._callbacks.onCategoryContext(name);
                return Clutter.EVENT_STOP;
            });
            if (sections.length > 1) {
                this._connectDrag(button, name, index);
            }
        }
        for (const {id, name} of filters) {
            const row = this._addRow(this.filterList);
            const button = this._addChoice(row, name, `View: ${name}`, () => this._callbacks.onFilter(id));
            this._filterButtons.push(button);
        }
    }

    _updateSelection(button, actionName, activate) {
        if (button === this.activeButton) {
            return;
        }
        const actionHadFocus = this.actionButton?.has_key_focus();
        this.activeButton?.set_checked(false);
        this.activeButton = button;
        button?.set_checked(true);
        this.actionButton?.destroy();
        this.actionButton = null;
        if (button && actionName) {
            this._addActions(button.get_parent(), actionName, activate);
        }
        if (actionHadFocus && this.bar.visible) {
            this.focusSelection();
        }
    }

    focusSelection() {
        const active = this.activeButton;
        const target = !this.bar.visible ? this.toggleButton
            : active && this.filterList.contains(active) && !this.filterList.visible
                ? this.filterToggle : active;
        target?.grab_key_focus();
    }

    restoreManagementFocus(origin) {
        if (this._narrow) {
            this._open = true;
            this._updateVisibility();
        }
        if (origin === 'filter-action' && this.actionButton &&
            this.filterList.contains(this.actionButton)) {
            this._showFilters(true);
        }
        const target = {
            'category-create': this.newCategoryButton,
            'filter-create': this.newFilterButton,
            'category-action': this.actionButton,
            'filter-action': this.actionButton,
        }[origin];
        if (target) {
            target.grab_key_focus();
        } else {
            this.focusSelection();
        }
    }

    setEmptyState(empty) {
        if (empty) {
            this.newCategoryButton.add_style_class_name('todo-sidebar-add-hint');
        } else {
            this.newCategoryButton.remove_style_class_name('todo-sidebar-add-hint');
        }
    }

    _connectDrag(button, name, index) {
        button._delegate = {
            getDragActor: () => new Clutter.Clone({source: button}),
            getDragActorSource: () => button,
        };
        const draggable = DND.makeDraggable(button, {manualMode: !St.DndStartGesture});
        if (draggable.startGesture) {
            button._todoDragGesture = draggable.startGesture;
        } else {
            // The legacy draggable uses actor signals instead of an enableable gesture.
            button.connect('button-press-event', (actor, event) =>
                this._managementOpen ? Clutter.EVENT_PROPAGATE : draggable._onButtonPress(actor, event));
            button.connect('touch-event', (actor, event) =>
                this._managementOpen ? Clutter.EVENT_PROPAGATE : draggable._onTouchEvent(actor, event));
        }
        draggable.connect('drag-begin', () => this._drag.onBegin(name, index));
        draggable.connect('drag-end', () => this._drag.onEnd());
    }

    _addChoice(row, label, accessibleName, activate) {
        const button = new St.Button({
            style_class: 'todo-sidebar-choice button',
            accessible_name: accessibleName,
            can_focus: true,
            toggle_mode: true,
            x_expand: true,
        });
        const title = new St.Label({text: label, x_expand: true});
        title.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        button.set_child(title);
        button.connect('clicked', () => {
            button.set_checked(button === this.activeButton);
            activate();
        });
        row.add_child(button);
        this._trackFocus(button);
        return button;
    }

    _addRow(group) {
        const item = makeSidebarColumn();
        const row = new St.BoxLayout({x_expand: true});
        item.add_child(row);
        group.add_child(item);
        return row;
    }

    _updateEditingBadge(button) {
        const item = button?.get_parent().get_parent();
        if (item === this._editingBadge?.get_parent()) {
            return;
        }
        this._editingBadge?.destroy();
        this._editingBadge = null;
        if (item) {
            const badge = new St.Label({text: 'Editing', style_class: 'todo-sidebar-editing'});
            this._editingBadge = badge;
            if (this.scroller.mapped) {
                this._revealEditingItem(badge, item);
            }
            item.add_child(badge);
        }
    }

    _revealEditingItem(badge, item) {
        let idleId = 0;
        const allocationId = badge.connect('notify::allocation', () => {
            badge.disconnect(allocationId);
            // The scroll range can still be updating during child allocation.
            idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                idleId = 0;
                if (this.scroller.mapped && badge.mapped && item.has_allocation()) {
                    this._scrollIntoView(item);
                }
                return GLib.SOURCE_REMOVE;
            });
        });
        badge.connect('destroy', () => {
            if (idleId) {
                GLib.source_remove(idleId);
            }
        });
    }

    _addActions(row, name, activate) {
        const button = makeIconButton(name, 'view-more-symbolic', activate);
        this.actionButton = button;
        row.add_child(button);
        this._trackFocus(button);
        return button;
    }

    _trackFocus(actor) {
        actor.connect('key-focus-in', () => this._scrollToFocus(actor));
        actor.connect('notify::allocation', () => this._scrollToFocus(actor));
    }

    _scrollToFocus(actor) {
        if (!actor.has_key_focus() || !actor.has_allocation()) {
            return;
        }
        this._scrollIntoView(actor);
    }

    _scrollIntoView(actor) {
        const adjustment = this.scroller.vadjustment;
        const [, top] = actor.get_transformed_position();
        const [, viewportTop] = this.scroller.get_transformed_position();
        const bottom = top + actor.get_height();
        if (top < viewportTop) {
            adjustment.value += top - viewportTop;
        } else if (bottom > viewportTop + adjustment.page_size) {
            adjustment.value += bottom - viewportTop - adjustment.page_size;
        }
    }
}
