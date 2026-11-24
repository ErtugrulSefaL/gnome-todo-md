import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

import * as Storage from './storage.js';

export class TabBar {
    constructor({onNewCategory, onViews}) {
        this.bar = new St.BoxLayout({style_class: 'todo-tab-bar'});
        this.bar.set_x_expand(true);
        this.bar.set_reactive(true); // receive scroll events

        this.tabsBox = new St.BoxLayout({style_class: 'todo-tab-strip'});
        this.scroller = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.AUTOMATIC,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            enable_mouse_scrolling: false,
        });
        this.scroller.add_child(this.tabsBox);
        this.scroller.set_x_expand(true);
        this.bar.connect('scroll-event', (_actor, event) => {
            const adj = this.scroller.hadjustment;
            if (!adj) {
                return Clutter.EVENT_PROPAGATE;
            }
            const direction = event.get_scroll_direction();
            if (direction === Clutter.ScrollDirection.SMOOTH) {
                const [dx, dy] = event.get_scroll_delta();
                adj.value += (dx + dy) * adj.step_increment;
                return Clutter.EVENT_STOP;
            }
            if (direction === Clutter.ScrollDirection.DOWN) {
                adj.value += adj.step_increment;
                return Clutter.EVENT_STOP;
            }
            if (direction === Clutter.ScrollDirection.UP) {
                adj.value -= adj.step_increment;
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // Far-right '+' — the new-category entry point, outside the scroller so
        // it is always reachable.
        this.newCategoryButton = new St.Button({
            style_class: 'todo-icon-button button',
            accessible_name: 'New category',
            can_focus: true,
            child: new St.Icon({
                icon_name: 'list-add-symbolic',
                style_class: 'system-status-icon',
            }),
        });
        this.newCategoryButton.set_x_align(Clutter.ActorAlign.END);
        this.newCategoryButton.set_y_align(Clutter.ActorAlign.CENTER);
        this.newCategoryButton.connect('clicked', () => {
            onNewCategory();
        });
        this.viewsButton = new St.Button({
            label: 'Views',
            accessible_name: 'Views',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'button todo-editor-button',
        });
        this.viewsButton.connect('clicked', onViews);

        this.bar.add_child(this.scroller);
        this.bar.add_child(this.viewsButton);
        this.bar.add_child(this.newCategoryButton);

        // The whole strip is one drop target for a category drag: the slot is computed from the pointer in dragMotion,
        // so acceptDrop only confirms it. The Shell walks up from the picked actor looking for `_delegate.acceptDrop`.
        this._drag = null;
        this.bar._delegate = {
            acceptDrop: () => this._drag !== null && this._drag.onDrop() === true,
        };
    }

    // Put the strip on the menu as its FIRST row. Refill-only: the scroller and its adjustments survive, so the horizontal scroll position does too.
    attach(menuBox) {
        menuBox.add_child(this.bar);
    }

    // Take the strip off the menu without destroying it; re-attached by `attach`.
    detach(menuBox) {
        this._focusedTab = this.tabsBox.get_children().find(tab => tab.has_key_focus());
        menuBox.remove_child(this.bar);
    }

    refill(sections, colors, activeCategory, onSelect, onActions, drag, views, activeViewId, onView) {
        this._drag = drag;
        const focus = this._focusedTab ?? this.tabsBox.get_children().find(tab => tab.has_key_focus());
        this._focusedTab = null;
        const focusedView = focus?._todoViewId;
        const focusedCategory = focus?._todoCategoryName;
        const focusedAll = focus && focus === this._allButton;
        this.tabsBox.remove_all_children();
        this._allButton = null;
        this._activeButton = null;
        this.firstSavedTab = null;
        if (sections.length > 1 || views.length > 0) {
            this._allButton = this._addButton('All', 'All tasks',
                activeViewId === null && activeCategory === null, () => onSelect(null));
            if (focusedAll) {
                this._allButton.grab_key_focus();
            }
        }
        for (const [index, {name}] of sections.entries()) {
            const label = name || 'Unnamed category';
            const checked = activeViewId === null && (activeCategory === name || !this._allButton);
            const button = this._addButton(label, `Category: ${label}`, checked, () => onSelect(name));
            button._todoCategoryName = name;
            button._todoCategoryIndex = index;
            button.set_style(Storage.categoryColorCss(name, colors));
            this._connectActions(button, name, onActions);
            if (sections.length > 1) {
                this._connectDrag(button, name);
            }
            if (focusedCategory === name) {
                button.grab_key_focus();
            }
        }
        if (views.length > 0) {
            this.tabsBox.add_child(new St.Widget({
                style_class: 'todo-tab-group-separator',
                reactive: false,
                can_focus: false,
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }
        for (const {id, name} of views) {
            const button = this._addButton(name, `View: ${name}`, activeViewId === id, () => onView(id));
            button._todoViewId = id;
            this.firstSavedTab ??= button;
            if (focusedView === id) {
                button.grab_key_focus();
            }
        }
    }

    focusSelection() {
        (this._activeButton ?? this.viewsButton).grab_key_focus();
    }

    hasAllTab() {
        return this._allButton !== null;
    }

    // Ring the category button when the document has no categories.
    setEmptyState(on) {
        if (on) {
            this.newCategoryButton.add_style_class_name('todo-tab-add-hint');
        } else {
            this.newCategoryButton.remove_style_class_name('todo-tab-add-hint');
        }
    }

    // Right-click on a category tab opens the same action panel the header's ⋮ button opens.
    _connectActions(button, categoryName, onActions) {
        if (categoryName === null) {
            return;
        }
        button.connect('button-press-event', (_actor, event) => {
            if (event.get_button() !== 3) {
                return Clutter.EVENT_PROPAGATE;
            }
            onActions(categoryName);
            return Clutter.EVENT_STOP;
        });
    }

    _connectDrag(button, categoryName) {
        button._delegate = {
            getDragActor: () => new Clutter.Clone({source: button}),
            getDragActorSource: () => button,
        };
        const draggable = DND.makeDraggable(button);
        draggable.connect('drag-begin',
            () => this._drag.onBegin(categoryName, button._todoCategoryIndex));
        draggable.connect('drag-end', () => this._drag.onEnd());
    }

    _addButton(label, accessibleName, checked, onSelect) {
        const button = new St.Button({
            style_class: 'todo-tab button',
            accessible_name: accessibleName,
            can_focus: true,
            toggle_mode: true,
            // The rail reserves the scrollbar's height, so the strip can end up
            // taller than the tabs; keep them centred instead of stretched.
            y_align: Clutter.ActorAlign.CENTER,
        });
        const tabLabel = new St.Label({text: label});
        tabLabel.clutter_text.set_ellipsize(Pango.EllipsizeMode.NONE);
        button.set_child(tabLabel);
        button.set_checked(checked);
        if (checked) {
            this._activeButton = button;
        }
        button.connect('clicked', onSelect);
        this.tabsBox.add_child(button);
        button.connect('key-focus-in', () => this._scrollTabToFocus(button));
        button.connect('notify::allocation', () => this._scrollTabToFocus(button));
        return button;
    }

    _scrollTabToFocus(tab) {
        if (!tab.has_key_focus() || !tab.has_allocation()) {
            return;
        }
        const adjustment = this.scroller.hadjustment;
        const left = this.tabsBox.get_allocation_box().x1 + tab.get_allocation_box().x1;
        const width = tab.get_width();
        if (left < adjustment.value || width > adjustment.page_size) {
            adjustment.value = left;
        } else if (left + width > adjustment.value + adjustment.page_size) {
            adjustment.value = left + width - adjustment.page_size;
        }
    }
}
