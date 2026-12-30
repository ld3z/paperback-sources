import {
  ContentRating,
  SourceIntents,
  type ExtensionInfo,
} from '@paperback/types'

export default {
  version: '1.0.0',
  name: 'Madokami',
  icon: 'icon.png',
  developers: [
    {
      name: 'ldez',
      github: 'https://github.com/ld3z/paperback-extensions',
    },
  ],
  description: 'Madokami manga archive. Requires an account.',
  contentRating: ContentRating.ADULT,
  badges: [
    {
      label: 'Account Required',
      backgroundColor: '#000000',
      textColor: '#ffffff',
    },
  ],
  language: 'ENG',
  capabilities: [
    SourceIntents.CHAPTER_PROVIDING,
    SourceIntents.SEARCH_RESULT_PROVIDING,
    SourceIntents.DISCOVER_SECTION_PROVIDING,
    SourceIntents.SETTINGS_FORM_PROVIDING,
  ],
} satisfies ExtensionInfo
