import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as ShellEntry from 'resource:///org/gnome/shell/ui/shellEntry.js';

import { rank } from './fuzzy.js';

const MAX_RESULTS = 8;
const ENTER_KEYS = [Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_ISO_Enter];

let commandSource = null;
let activePalette = null;
let pendingActionId = null;

export function disable() {
    activePalette?.close();
    activePalette = null;
    commandSource = null;
    if (pendingActionId)
        GLib.source_remove(pendingActionId);
    pendingActionId = null;
}

export function setCommandSource(source) {
    commandSource = source;
}

export function open() {
    if (activePalette || !commandSource)
        return;

    const palette = new CommandPaletteDialog(commandSource());
    activePalette = palette;
    palette.connect('destroy', () => {
        if (activePalette === palette)
            activePalette = null;
    });
    if (!palette.open()) {
        activePalette = null;
        palette.destroy();
    }
}

const CommandPaletteDialog = GObject.registerClass(
class CommandPaletteDialog extends ModalDialog.ModalDialog {
    _init(commands) {
        super._init({
            styleClass: 'paperwm-command-palette',
            destroyOnClose: true,
        });

        this._commands = commands;
        this._results = [];
        this._selectedIndex = 0;
        this._activationKey = null;
        this._escapePressed = false;
        this._activated = false;

        const content = new St.BoxLayout({
            style_class: 'paperwm-command-palette-content',
            vertical: true,
            x_expand: true,
        });
        this.contentLayout.add_child(content);

        this._entry = new St.Entry({
            style_class: 'paperwm-command-palette-entry',
            hint_text: 'Type a PaperWM command',
            can_focus: true,
            x_expand: true,
        });
        ShellEntry.addContextMenu(this._entry);
        content.add_child(this._entry);
        this.setInitialKeyFocus(this._entry.clutter_text);

        this._resultsBox = new St.BoxLayout({
            style_class: 'paperwm-command-palette-results',
            vertical: true,
            x_expand: true,
        });
        content.add_child(this._resultsBox);

        this._entry.clutter_text.connect('text-changed', () => this._updateResults());
        this._connectKeyEvents();
        this._updateResults();
    }

    _connectKeyEvents() {
        if (Clutter.KeyController) {
            const controller = new Clutter.KeyController();
            controller.connect('key-press', () => {
                const [, symbol] = controller.get_key();
                return this._onKeyPress(symbol);
            });
            controller.connect('key-release', () => {
                const [, symbol] = controller.get_key();
                return this._onKeyRelease(symbol);
            });
            this._entry.clutter_text.add_action(controller);
            return;
        }

        this._entry.clutter_text.connect('key-press-event', (_actor, event) =>
            this._onKeyPress(event.get_key_symbol()));
        this._entry.clutter_text.connect('key-release-event', (_actor, event) =>
            this._onKeyRelease(event.get_key_symbol()));
    }

    _onKeyPress(symbol) {
        if (symbol === Clutter.KEY_Escape) {
            this._escapePressed = true;
            return Clutter.EVENT_STOP;
        }
        if (ENTER_KEYS.includes(symbol)) {
            this._activationKey = symbol;
            return Clutter.EVENT_STOP;
        }
        if ([Clutter.KEY_Down, Clutter.KEY_Tab].includes(symbol)) {
            this._moveSelection(1);
            return Clutter.EVENT_STOP;
        }
        if ([Clutter.KEY_Up, Clutter.KEY_ISO_Left_Tab].includes(symbol)) {
            this._moveSelection(-1);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onKeyRelease(symbol) {
        if (symbol === Clutter.KEY_Escape && this._escapePressed) {
            this._escapePressed = false;
            this.close();
            return Clutter.EVENT_STOP;
        }
        if (symbol === this._activationKey) {
            this._activationKey = null;
            this._activateSelected();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _updateResults() {
        this._results = rank(this._commands, this._entry.get_text()).slice(0, MAX_RESULTS);
        this._selectedIndex = 0;
        this._resultsBox.destroy_all_children();

        if (this._results.length === 0) {
            this._resultsBox.add_child(new St.Label({
                style_class: 'paperwm-command-palette-empty',
                text: 'No matching commands',
            }));
            return;
        }

        this._results.forEach(command => {
            const row = new St.BoxLayout({ x_expand: true });
            row.add_child(new St.Label({
                style_class: 'paperwm-command-palette-label',
                text: command.label,
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
                y_align: Clutter.ActorAlign.CENTER,
            }));
            if (command.shortcut) {
                row.add_child(new St.Label({
                    style_class: 'paperwm-command-palette-shortcut',
                    text: command.shortcut,
                    y_align: Clutter.ActorAlign.CENTER,
                }));
            }

            const button = new St.Button({
                style_class: 'paperwm-command-palette-result',
                child: row,
                can_focus: false,
                reactive: true,
                x_expand: true,
            });
            button.connect('clicked', () => this._activate(command));
            this._resultsBox.add_child(button);
        });
        this._syncSelection();
    }

    _moveSelection(offset) {
        if (this._results.length === 0)
            return;
        this._selectedIndex = (this._selectedIndex + offset + this._results.length) %
            this._results.length;
        this._syncSelection();
    }

    _syncSelection() {
        this._resultsBox.get_children().forEach((row, index) => {
            if (index === this._selectedIndex)
                row.add_style_pseudo_class('selected');
            else
                row.remove_style_pseudo_class('selected');
        });
    }

    _activateSelected() {
        const command = this._results[this._selectedIndex];
        if (command)
            this._activate(command);
    }

    _activate(command) {
        if (this._activated)
            return;
        this._activated = true;
        this.close();
        pendingActionId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            pendingActionId = null;
            command.activate();
            return GLib.SOURCE_REMOVE;
        });
    }
});
