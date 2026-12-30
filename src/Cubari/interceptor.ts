import {
  PaperbackInterceptor,
  type Request,
  type Response,
} from '@paperback/types'
import { ACCEPT_LANGUAGE } from '../common/http.js'
import { BASE_URL } from './model.js'

/** Supplies the referer and headers Cubari's image proxies expect. */
export class CubariInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    const headers: Record<string, string> = { ...request.headers }
    headers['Accept-Language'] ??= ACCEPT_LANGUAGE
    if (!headers['Referer'] && !request.url.startsWith(BASE_URL)) {
      headers['Referer'] = `${BASE_URL}/`
    }
    if (headers['Accept']?.includes('image') && !request.url.startsWith(BASE_URL)) {
      headers['Referer'] = `${BASE_URL}/`
    }
    return { ...request, headers }
  }

  override async interceptResponse(
    _request: Request,
    _response: Response,
    data: ArrayBuffer
  ): Promise<ArrayBuffer> {
    return data
  }
}
