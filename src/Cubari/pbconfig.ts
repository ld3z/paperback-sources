import {
  ContentRating,
  SourceIntents,
  type ExtensionInfo,
} from '@paperback/types'

export default {
  version: '1.0.0',
  name: 'Cubari',
  icon: 'icon.png',
  developers: [
    {
      name: 'ldez',
      github: 'https://github.com/ld3z/paperback-extensions',
    },
  ],
  description:
    'Proxy reader for Cubari.moe series, Imgur albums, Reddit galleries, and GitHub JSON.',
  contentRating: ContentRating.MATURE,
  badges: [
    {
      label: 'URL Support',
      backgroundColor: '#2b2f33',
      textColor: '#ffffff',
    },
  ],
  capabilities: [
    SourceIntents.CHAPTER_PROVIDING,
    SourceIntents.SEARCH_RESULT_PROVIDING,
    SourceIntents.DISCOVER_SECTION_PROVIDING,
    SourceIntents.SETTINGS_FORM_PROVIDING,
  ],
} satisfies ExtensionInfo
