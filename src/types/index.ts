export type MediaType = 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';

export interface MetaMediaItem {
  id: string;
  media_type: MediaType;
  caption?: string;
  permalink?: string;
  media_url?: string;
  thumbnail_url?: string;
  like_count?: number;
  comments_count?: number;
  timestamp?: string;
}

export interface MetaPagingCursors {
  before?: string;
  after?: string;
}

export interface MetaPagedResponse<T> {
  data: T[];
  paging?: {
    cursors?: MetaPagingCursors;
    next?: string;
  };
}

export type SyncType = 'top' | 'recent';

export interface HashtagRow {
  id: number;
  name: string;
  meta_hashtag_id: string | null;
}
