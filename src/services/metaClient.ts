import axios from 'axios';
import { config } from '../config';
import { MetaMediaItem, MetaPagedResponse, SyncType } from '../types';

const http = axios.create({ baseURL: config.meta.graphApiBaseUrl, timeout: 15000 });

const MEDIA_FIELDS = [
  'id',
  'media_type',
  'caption',
  'permalink',
  'media_url',
  'thumbnail_url',
  'like_count',
  'comments_count',
  'timestamp',
].join(',');

export class MetaClient {
  private accessToken: string;
  private igUserId: string;

  constructor(accessToken = config.meta.accessToken, igUserId = config.meta.igUserId) {
    this.accessToken = accessToken;
    this.igUserId = igUserId;
  }

  /** Resolves a hashtag name (e.g. "matcha") to Meta's internal hashtag id. */
  async resolveHashtagId(hashtagName: string): Promise<string> {
    const res = await http.get('/ig_hashtag_search', {
      params: {
        user_id: this.igUserId,
        q: hashtagName,
        access_token: this.accessToken,
      },
    });

    const first = res.data?.data?.[0];
    if (!first?.id) {
      throw new Error(`Meta returned no hashtag id for "${hashtagName}"`);
    }
    return first.id;
  }

  /**
   * Fetches media for a hashtag from either the top_media or recent_media
   * edge, following the `after` cursor until either Meta stops returning a
   * next page or we hit `maxItems`. This is the piece that lets a single
   * sync safely pull up to 500 items across many pages without the caller
   * having to know anything about cursors.
   */
  async fetchHashtagMedia(
    metaHashtagId: string,
    syncType: SyncType,
    maxItems: number,
    pageSize: number
  ): Promise<MetaMediaItem[]> {
    const edge = syncType === 'top' ? 'top_media' : 'recent_media';
    const items: MetaMediaItem[] = [];
    let after: string | undefined;

    while (items.length < maxItems) {
      const remaining = maxItems - items.length;

      const res = await http.get<MetaPagedResponse<MetaMediaItem>>(`/${metaHashtagId}/${edge}`, {
        params: {
          user_id: this.igUserId,
          fields: MEDIA_FIELDS,
          limit: Math.min(pageSize, remaining),
          after,
          access_token: this.accessToken,
        },
      });

      const page = res.data.data || [];
      items.push(...page);

      after = res.data.paging?.cursors?.after;
      const hasNextPage = Boolean(res.data.paging?.next) && Boolean(after);

      if (!hasNextPage || page.length === 0) break;
    }

    return items.slice(0, maxItems);
  }
}
