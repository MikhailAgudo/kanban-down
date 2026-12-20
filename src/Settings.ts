import update, { Spec } from 'immutability-helper';
import {
  App,
  DropdownComponent,
  Modal,
  PluginSettingTab,
  Setting,
  ToggleComponent,
} from 'obsidian';

import { KanbanView } from './KanbanView';
import { c, generateInstanceId } from './components/helpers';
import {
  DataKey,
  DateColor,
  TagColor,
  TagColorSetting,
  TagColorSettingTemplate,
  TagSort,
} from './components/types';
import { t } from './lang/helpers';
import KanbanPlugin from './main';
import { frontmatterKey } from './parsers/common';
import { createSearchSelect, getListOptions } from './settingHelpers';
import { cleanUpTagSettings, renderTagSettings } from './settings/TagColorSettings';

const numberRegEx = /^\d+(?:\.\d+)?$/;

// Boards saved with the removed table view ('table') open as a board.
export type KanbanFormat = 'basic' | 'board' | 'table' | 'list';
export type CardQuantityFractionFormat = 'mixed' | 'improper';

export interface KanbanSettings {
  [frontmatterKey]?: KanbanFormat;
  'append-archive-date'?: boolean;
  'archive-date-format'?: string;
  'archive-date-separator'?: string;
  'archive-with-date'?: boolean;
  'date-colors'?: DateColor[];
  'date-display-format'?: string;
  'date-format'?: string;
  'date-picker-week-start'?: number;
  'date-time-display-format'?: string;
  'date-trigger'?: string;
  'card-quantity-fraction-format'?: CardQuantityFractionFormat;
  'card-quantity-unit'?: string;
  'full-list-lane-width'?: boolean;
  'hide-card-count'?: boolean;
  'inline-metadata-position'?: 'body' | 'footer' | 'metadata-table';
  'lane-width'?: number;
  'link-date-to-daily-note'?: boolean;
  'list-collapse'?: boolean[];
  'max-archive-size'?: number;
  'metadata-keys'?: DataKey[];
  'move-dates'?: boolean;
  'move-tags'?: boolean;
  'move-task-metadata'?: boolean;
  'new-card-insertion-method'?: 'prepend' | 'prepend-compact' | 'append';
  'new-line-trigger'?: 'enter' | 'shift-enter';
  'new-note-folder'?: string;
  'new-note-template'?: string;
  'show-add-list'?: boolean;
  'show-archive-all'?: boolean;
  'show-board-settings'?: boolean;
  'show-checkboxes'?: boolean;
  'show-relative-date'?: boolean;
  'show-search'?: boolean;
  'show-set-view'?: boolean;
  'show-view-as-markdown'?: boolean;
  'table-sizing'?: Record<string, number>;
  'tag-action'?: 'kanban' | 'obsidian';
  'tag-colors'?: TagColor[];
  'tag-sort'?: TagSort[];
  'time-format'?: string;
  'time-trigger'?: string;
}

export interface KanbanViewSettings {
  [frontmatterKey]?: KanbanFormat;
  'list-collapse'?: boolean[];
}

export const settingKeyLookup: Set<keyof KanbanSettings> = new Set([
  frontmatterKey,
  'append-archive-date',
  'archive-date-format',
  'archive-date-separator',
  'archive-with-date',
  'date-colors',
  'date-display-format',
  'date-format',
  'date-picker-week-start',
  'date-time-display-format',
  'date-trigger',
  'card-quantity-fraction-format',
  'card-quantity-unit',
  'full-list-lane-width',
  'hide-card-count',
  'inline-metadata-position',
  'lane-width',
  'link-date-to-daily-note',
  'list-collapse',
  'max-archive-size',
  'metadata-keys',
  'move-dates',
  'move-tags',
  'move-task-metadata',
  'new-card-insertion-method',
  'new-line-trigger',
  'new-note-folder',
  'new-note-template',
  'show-add-list',
  'show-archive-all',
  'show-board-settings',
  'show-checkboxes',
  'show-relative-date',
  'show-search',
  'show-set-view',
  'show-view-as-markdown',
  'table-sizing',
  'tag-action',
  'tag-colors',
  'tag-sort',
  'time-format',
  'time-trigger',
]);

// Settings that no longer have a setting in the UI. Values already saved in
// boards or the plugin settings are kept in the files but ignored, so every
// board behaves as if they were never set.
export const retiredSettingKeys: ReadonlySet<keyof KanbanSettings> = new Set<keyof KanbanSettings>([
  'append-archive-date',
  'archive-date-format',
  'archive-date-separator',
  'date-colors',
  'date-display-format',
  'full-list-lane-width',
  'hide-card-count',
  'inline-metadata-position',
  'link-date-to-daily-note',
  'max-archive-size',
  'metadata-keys',
  'move-dates',
  'move-tags',
  'move-task-metadata',
  'show-add-list',
  'show-archive-all',
  'show-board-settings',
  'show-checkboxes',
  'show-relative-date',
  'show-search',
  'show-set-view',
  'show-view-as-markdown',
  'table-sizing',
  'tag-action',
  'tag-sort',
]);

/**
 * What each removed setting reads as, which is the value it had when it was never
 * set. Settings left out read as unset (null). Nothing in the plugin reads these
 * any more, but a board's code can still ask for them.
 */
export function retiredSettingValues(dateFormat: string, timeFormat: string): KanbanSettings {
  return {
    'archive-date-format': `${dateFormat} ${timeFormat}`,
    'archive-date-separator': '',
    'date-colors': [],
    'date-display-format': dateFormat,
    'inline-metadata-position': 'body',
    'metadata-keys': [],
    'show-add-list': true,
    'show-archive-all': true,
    'show-board-settings': true,
    'show-search': true,
    'show-set-view': true,
    'show-view-as-markdown': true,
    'tag-action': 'obsidian',
    'tag-sort': [],
  };
}

// Settings that are only read from the plugin settings, never from a board.
export const globalOnlySettingKeys: ReadonlySet<keyof KanbanSettings> = new Set<
  keyof KanbanSettings
>([
  'archive-with-date',
  'date-picker-week-start',
  'new-card-insertion-method',
  'new-line-trigger',
  'new-note-folder',
  'new-note-template',
]);

export type SettingRetriever = <K extends keyof KanbanSettings>(
  key: K,
  supplied?: KanbanSettings
) => KanbanSettings[K];

export interface SettingsManagerConfig {
  onSettingsChange: (newSettings: KanbanSettings) => void;
}

export class SettingsManager {
  win: Window;
  app: App;
  plugin: KanbanPlugin;
  config: SettingsManagerConfig;
  settings: KanbanSettings;
  cleanupFns: Array<() => void> = [];
  applyDebounceTimer: number = 0;

  constructor(plugin: KanbanPlugin, config: SettingsManagerConfig, settings: KanbanSettings) {
    this.app = plugin.app;
    this.plugin = plugin;
    this.config = config;
    this.settings = settings;
  }

  applySettingsUpdate(spec: Spec<KanbanSettings>) {
    this.win.clearTimeout(this.applyDebounceTimer);

    this.applyDebounceTimer = this.win.setTimeout(() => {
      this.settings = update(this.settings, spec);
      this.config.onSettingsChange(this.settings);
    }, 1000);
  }

  getSetting(key: keyof KanbanSettings, local: boolean) {
    if (local) {
      return [this.settings[key], this.plugin.settings[key]];
    }

    return [this.settings[key], null];
  }

  constructUI(contentEl: HTMLElement, heading: string, local: boolean) {
    this.win = contentEl.win;

    const { templateFiles, vaultFolders, templateWarning } = getListOptions(this.app);

    contentEl.createEl('h3', { text: heading });

    if (local) {
      contentEl.createEl('p', {
        text: t('These settings will take precedence over the default Kanban board settings.'),
      });
    } else {
      contentEl.createEl('p', {
        text: t(
          'Set the default Kanban board settings. Settings can be overridden on a board-by-board basis.'
        ),
      });
    }

    if (!local) {
      new Setting(contentEl)
        .setName(t('New line trigger'))
        .setDesc(
          t(
            'Select whether Enter or Shift+Enter creates a new line. The opposite of what you choose will create and complete editing of cards and lists.'
          )
        )
        .addDropdown((dropdown) => {
          dropdown.addOption('shift-enter', t('Shift + Enter'));
          dropdown.addOption('enter', t('Enter'));

          const [value, globalValue] = this.getSetting('new-line-trigger', local);

          dropdown.setValue((value as string) || (globalValue as string) || 'shift-enter');
          dropdown.onChange((value) => {
            this.applySettingsUpdate({
              'new-line-trigger': {
                $set: value as 'enter' | 'shift-enter',
              },
            });
          });
        });

      new Setting(contentEl)
        .setName(t('Prepend / append new cards'))
        .setDesc(
          t(
            'This setting controls whether new cards are added to the beginning or end of the list.'
          )
        )
        .addDropdown((dropdown) => {
          dropdown.addOption('prepend', t('Prepend'));
          dropdown.addOption('prepend-compact', t('Prepend (compact)'));
          dropdown.addOption('append', t('Append'));

          const [value, globalValue] = this.getSetting('new-card-insertion-method', local);

          dropdown.setValue((value as string) || (globalValue as string) || 'append');
          dropdown.onChange((value) => {
            this.applySettingsUpdate({
              'new-card-insertion-method': {
                $set: value as 'prepend' | 'append',
              },
            });
          });
        });

      new Setting(contentEl)
        .setName(t('Note template'))
        .setDesc(t('This template will be used when creating new notes from Kanban cards.'))
        .then(
          createSearchSelect({
            choices: templateFiles,
            key: 'new-note-template',
            warningText: templateWarning,
            local,
            placeHolderStr: t('No template'),
            manager: this,
          })
        );

      new Setting(contentEl)
        .setName(t('Note folder'))
        .setDesc(
          t(
            'Notes created from Kanban cards will be placed in this folder. If blank, they will be placed in the default location for this vault.'
          )
        )
        .then(
          createSearchSelect({
            choices: vaultFolders,
            key: 'new-note-folder',
            local,
            placeHolderStr: t('Default folder'),
            manager: this,
          })
        );
    }

    new Setting(contentEl)
      .setName(t('Card quantity units'))
      .setDesc(
        t(
          'Total cards that begin with a quantity followed by one of these units. Separate units with commas, for example: st, gp, sp, cp. Each lane only shows the units its cards use. Leave blank to disable lane totals.'
        )
      )
      .then((setting) => {
        let unitInput: HTMLInputElement;

        setting
          .addText((text) => {
            unitInput = text.inputEl;
            const [value, globalValue] = this.getSetting('card-quantity-unit', local);

            text.setValue(typeof value === 'string' ? value : '');
            text.setPlaceholder(
              typeof globalValue === 'string' && globalValue ? globalValue : t('No unit configured')
            );
            text.onChange((newValue) => {
              this.applySettingsUpdate({
                'card-quantity-unit': {
                  $set: newValue.trim(),
                },
              });
            });
          })
          .addExtraButton((button) => {
            button
              .setIcon('lucide-rotate-ccw')
              .setTooltip(t('Reset to default'))
              .onClick(() => {
                const [, globalValue] = this.getSetting('card-quantity-unit', local);
                unitInput.value = typeof globalValue === 'string' ? globalValue : '';

                this.applySettingsUpdate({
                  $unset: ['card-quantity-unit'],
                });
              });
          });
      });

    new Setting(contentEl)
      .setName(t('Lane total fraction format'))
      .setDesc(t('Choose how fractional lane totals are displayed.'))
      .then((setting) => {
        let formatDropdown: DropdownComponent;

        setting
          .addDropdown((dropdown) => {
            formatDropdown = dropdown;
            dropdown.addOption('mixed', t('Mixed fractions (3 1/2)'));
            dropdown.addOption('improper', t('Improper fractions (7/2)'));

            const [value, globalValue] = this.getSetting('card-quantity-fraction-format', local);
            dropdown.setValue((value as string) || (globalValue as string) || 'mixed');
            dropdown.onChange((newValue) => {
              this.applySettingsUpdate({
                'card-quantity-fraction-format': {
                  $set: newValue as CardQuantityFractionFormat,
                },
              });
            });
          })
          .addExtraButton((button) => {
            button
              .setIcon('lucide-rotate-ccw')
              .setTooltip(t('Reset to default'))
              .onClick(() => {
                const [, globalValue] = this.getSetting('card-quantity-fraction-format', local);
                formatDropdown.setValue((globalValue as string) || 'mixed');

                this.applySettingsUpdate({
                  $unset: ['card-quantity-fraction-format'],
                });
              });
          });
      });

    new Setting(contentEl)
      .setName(t('List width'))
      .setDesc(t('Enter a number to set the list width in pixels.'))
      .addText((text) => {
        const [value, globalValue] = this.getSetting('lane-width', local);

        text.inputEl.setAttr('type', 'number');
        text.inputEl.placeholder = `${globalValue ? globalValue : '272'} (default)`;
        text.inputEl.value = value ? value.toString() : '';

        text.onChange((val) => {
          if (val && numberRegEx.test(val)) {
            text.inputEl.removeClass('error');

            this.applySettingsUpdate({
              'lane-width': {
                $set: parseInt(val),
              },
            });

            return;
          }

          if (val) {
            text.inputEl.addClass('error');
          }

          this.applySettingsUpdate({
            $unset: ['lane-width'],
          });
        });
      });

    contentEl.createEl('h4', { text: t('Tags') });

    new Setting(contentEl).then((setting) => {
      const [value] = this.getSetting('tag-colors', local);

      const keys: TagColorSetting[] = ((value || []) as TagColor[]).map((k) => {
        return {
          ...TagColorSettingTemplate,
          id: generateInstanceId(),
          data: k,
        };
      });

      renderTagSettings(setting.settingEl, keys, (keys: TagColorSetting[]) =>
        this.applySettingsUpdate({
          'tag-colors': {
            $set: keys.map((k) => k.data),
          },
        })
      );

      this.cleanupFns.push(() => {
        if (setting.settingEl) {
          cleanUpTagSettings(setting.settingEl);
        }
      });
    });

    if (!local) {
      contentEl.createEl('h4', { text: t('Date & Time') });

      new Setting(contentEl)
        .setName(t('Add date and time to archived cards'))
        .setDesc(
          t(
            'When toggled, the current date and time will be added to the card title when it is archived. Eg. - [ ] 2021-05-14 10:00am My card title'
          )
        )
        .then((setting) => {
          let toggleComponent: ToggleComponent;

          setting
            .addToggle((toggle) => {
              toggleComponent = toggle;

              const [value, globalValue] = this.getSetting('archive-with-date', local);

              if (value !== undefined) {
                toggle.setValue(value as boolean);
              } else if (globalValue !== undefined) {
                toggle.setValue(globalValue as boolean);
              }

              toggle.onChange((newValue) => {
                this.applySettingsUpdate({
                  'archive-with-date': {
                    $set: newValue,
                  },
                });
              });
            })
            .addExtraButton((b) => {
              b.setIcon('lucide-rotate-ccw')
                .setTooltip(t('Reset to default'))
                .onClick(() => {
                  const [, globalValue] = this.getSetting('archive-with-date', local);
                  toggleComponent.setValue(!!globalValue);

                  this.applySettingsUpdate({
                    $unset: ['archive-with-date'],
                  });
                });
            });
        });

      new Setting(contentEl)
        .setName(t('Calendar: first day of week'))
        .setDesc(t('Override which day is used as the start of the week'))
        .addDropdown((dropdown) => {
          dropdown.addOption('', t('default'));
          dropdown.addOption('0', t('Sunday'));
          dropdown.addOption('1', t('Monday'));
          dropdown.addOption('2', t('Tuesday'));
          dropdown.addOption('3', t('Wednesday'));
          dropdown.addOption('4', t('Thursday'));
          dropdown.addOption('5', t('Friday'));
          dropdown.addOption('6', t('Saturday'));

          const [value, globalValue] = this.getSetting('date-picker-week-start', local);

          dropdown.setValue(value?.toString() || globalValue?.toString() || '');
          dropdown.onChange((value) => {
            if (value) {
              this.applySettingsUpdate({
                'date-picker-week-start': {
                  $set: Number(value),
                },
              });
            } else {
              this.applySettingsUpdate({
                $unset: ['date-picker-week-start'],
              });
            }
          });
        });
    }
  }

  cleanUp() {
    this.win = null;
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
  }
}

export class SettingsModal extends Modal {
  view: KanbanView;
  settingsManager: SettingsManager;

  constructor(view: KanbanView, config: SettingsManagerConfig, settings: KanbanSettings) {
    super(view.app);

    this.view = view;
    this.settingsManager = new SettingsManager(view.plugin, config, settings);
  }

  onOpen() {
    const { contentEl, modalEl } = this;

    modalEl.addClass(c('board-settings-modal'));

    this.settingsManager.constructUI(contentEl, this.view.file.basename, true);
  }

  onClose() {
    const { contentEl } = this;

    this.settingsManager.cleanUp();
    contentEl.empty();
  }
}

export class KanbanSettingsTab extends PluginSettingTab {
  plugin: KanbanPlugin;
  settingsManager: SettingsManager;

  constructor(plugin: KanbanPlugin, config: SettingsManagerConfig) {
    super(plugin.app, plugin);
    this.plugin = plugin;
    this.settingsManager = new SettingsManager(plugin, config, plugin.settings);
  }

  display() {
    const { containerEl } = this;

    containerEl.empty();
    containerEl.addClass(c('board-settings-modal'));

    this.settingsManager.constructUI(containerEl, t('Kanban Plugin'), false);
  }
}
