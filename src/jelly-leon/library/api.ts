/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-002) zijn snake_case */
/**
 * Jelly Leon: aanroep naar de module Metadata van de serverplugin voor de bibliotheeksectie anime (B03-002, ADR-0047).
 * Alles loopt via de bestaande `ApiClient` van de webclient. Een status >= 400 komt als afgewezen belofte met de
 * `Response` (zie `httpStatus` in `jelly-leon/recommendations/api`).
 */
import type { ApiClient } from 'jellyfin-apiclient';

/** Een film of serie in de sectie; de ID's zijn die van de server (de overlay voegt niets samen of splitst niets). */
export interface SectionItem {
    item_id: string;
    kind: 'movie' | 'series';
    name: string | null;
    external_ids: Record<string, string>;
}

export interface Section {
    section: string;
    items: SectionItem[];
    next_cursor: string | null;
}

/** Hoeveel titels per pagina (de server staat 1 tot 200 toe). */
export const SECTION_PAGE_SIZE = 30;

export function getSection(apiClient: ApiClient, section: 'anime', cursor?: string | null): Promise<Section> {
    const params: Record<string, string | number> = { limit: SECTION_PAGE_SIZE };
    if (cursor) params.cursor = cursor;
    return apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`media/v1/metadata/sections/${section}`, params),
        dataType: 'json'
    }) as Promise<Section>;
}
/* eslint-enable @typescript-eslint/naming-convention */
