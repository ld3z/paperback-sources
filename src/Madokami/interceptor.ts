import {
  PaperbackInterceptor,
  type Request,
  type Response,
} from '@paperback/types'
import { BASE_URL } from './constants.js'
import { getAuthHeader } from './settings.js'

/** Adds Madokami Basic auth to both API and image requests for the site. */
export class MadokamiAuthInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    if (!request.url.startsWith(BASE_URL)) return request
    if (request.headers?.['Authorization'] !== undefined) return request

    const authHeader = getAuthHeader()
    if (!authHeader) return request

    return {
      ...request,
      headers: { ...request.headers, Authorization: authHeader },
    }
  }

  override async interceptResponse(
    _request: Request,
    _response: Response,
    data: ArrayBuffer
  ): Promise<ArrayBuffer> {
    return data
  }
}
