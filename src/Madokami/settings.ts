import {
  ButtonRow,
  Form,
  InputRow,
  LabelRow,
  Section,
  type FormSectionElement,
} from '@paperback/types'
import { HTML_ACCEPT, sendRequest } from '../common/http.js'
import { BASE_URL } from './constants.js'
import { basicAuthHeader } from './utils.js'

const CREDENTIALS_KEY = 'Madokami.credentials'

export type Credentials = {
  username: string
  password: string
}

export function getCredentials(): Credentials | null {
  const saved = Application.getSecureState(CREDENTIALS_KEY)
  if (!saved || typeof saved !== 'object') return null
  const { username, password } = saved as Partial<Credentials>
  return typeof username === 'string' &&
    typeof password === 'string' &&
    username &&
    password
    ? { username, password }
    : null
}

export function setCredentials(credentials: Credentials): void {
  Application.setSecureState(credentials, CREDENTIALS_KEY)
}

export function clearCredentials(): void {
  Application.setSecureState(undefined, CREDENTIALS_KEY)
}

export function getAuthHeader(): string | null {
  const credentials = getCredentials()
  return credentials
    ? basicAuthHeader(credentials.username, credentials.password)
    : null
}

export class MadokamiSettingsForm extends Form {
  username = getCredentials()?.username ?? ''
  password = getCredentials()?.password ?? ''

  override readonly requiresExplicitSubmission = true

  async usernameDidChange(value: string): Promise<void> {
    this.username = value
  }

  async passwordDidChange(value: string): Promise<void> {
    this.password = value
  }

  async signOut(): Promise<void> {
    clearCredentials()
    this.username = ''
    this.password = ''
    this.reloadForm()
  }

  override getSections(): FormSectionElement<unknown>[] {
    const credentials = getCredentials()
    return [
      Section(
        {
          id: 'account',
          header: 'Account',
          footer: 'Madokami requires an account to browse and read.',
        },
        [
          LabelRow('status', {
            title: 'Status',
            value: {
              text: credentials
                ? `Signed in as ${credentials.username}`
                : 'Not signed in',
              style: credentials ? 'success' : 'warning',
            },
          }),
          InputRow('username', {
            title: 'Username',
            value: this.username,
            onValueChange: Application.Selector(
              this as MadokamiSettingsForm,
              'usernameDidChange'
            ),
          }),
          InputRow('password', {
            title: 'Password',
            value: this.password,
            isSecureEntry: true,
            onValueChange: Application.Selector(
              this as MadokamiSettingsForm,
              'passwordDidChange'
            ),
          }),
          ...(credentials
            ? [
                ButtonRow('signOut', {
                  title: 'Sign Out',
                  onSelect: Application.Selector(
                    this as MadokamiSettingsForm,
                    'signOut'
                  ),
                }),
              ]
            : []),
        ]
      ),
    ]
  }

  override async formDidSubmit(): Promise<void> {
    const username = this.username.trim()
    const password = this.password.trim()
    if (!username || !password) {
      throw new Error('Enter both your Madokami username and password.')
    }

    const authHeader = basicAuthHeader(username, password)
    const response = await sendRequest({
      url: `${BASE_URL}/`,
      headers: { Accept: HTML_ACCEPT, Authorization: authHeader },
      allowedStatuses: [200, 401],
    })
    if (response.response.status === 401) {
      throw new Error('Invalid Madokami username or password.')
    }

    setCredentials({ username, password })
    this.reloadForm()
  }
}
