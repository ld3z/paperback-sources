import {
  ButtonRow,
  Form,
  LabelRow,
  Section,
  ToggleRow,
  closureSelector,
  type FormSectionElement,
} from '@paperback/types'
import { clearHistory, loadHistory, setPinned } from './history.js'
import { SEARCH_FALLBACK_MSG } from './model.js'

export class CubariSettingsForm extends Form {
  async clear(): Promise<void> {
    clearHistory()
    this.reloadForm()
  }

  override getSections(): FormSectionElement<unknown>[] {
    const history = loadHistory()
    return [
      Section(
        {
          id: 'history',
          header: 'Saved Series',
          footer: SEARCH_FALLBACK_MSG,
        },
        [
          LabelRow('hint', {
            title: 'Search for a URL to add a series',
            subtitle: SEARCH_FALLBACK_MSG,
            isDisabled: true,
          }),
          ...history.map((entry) =>
            ToggleRow(`pin-${entry.id}`, {
              title: entry.title,
              subtitle: 'Pin to Discover',
              value: entry.pinned,
              onValueChange: closureSelector(
                this as CubariSettingsForm,
                `pin-${entry.id}`,
                async (pinned: boolean) => {
                  setPinned(entry.id, pinned)
                  this.reloadForm()
                }
              ),
            })
          ),
          ...(history.length
            ? [
                ButtonRow('clearHistory', {
                  title: 'Clear History',
                  onSelect: Application.Selector(
                    this as CubariSettingsForm,
                    'clear'
                  ),
                }),
              ]
            : []),
        ]
      ),
    ]
  }
}
