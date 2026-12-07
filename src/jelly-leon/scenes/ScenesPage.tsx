/**
 * Jelly Leon: de route-pagina van de scènezoeker (route `#/jellyleon/scenes`, haak H-ROUTE / JLW-0010).
 * Dunne React-schil in de upstream-`Page`; het scherm zelf is {@link ScenesPage} (DOM, upstream-opmaak).
 */
import React, { type FC, useEffect, useRef } from 'react';

import Page from 'components/Page';
import { playbackManager } from 'components/playback/playbackmanager';
import { ServerConnections } from 'lib/jellyfin-apiclient';

import { ScenesPage } from './page';
import { SCENE_STRINGS as S } from './strings';
import './scenes.scss';

const ScenesRoute: FC = () => {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const apiClient = ServerConnections.currentApiClient();
        if (!ref.current || !apiClient) return;
        new ScenesPage(ref.current, {
            apiClient,
            play: (itemId, startPositionTicks) => playbackManager.play({
                ids: [ itemId ],
                serverId: apiClient.serverId(),
                startPositionTicks
            })
        }).render();
    }, []);

    return (
        <Page
            id='jlScenesPage'
            className='libraryPage userPreferencesPage noSecondaryNavPage mainAnimatedPage'
            title={S.title}
        >
            <div className='padded-left padded-right padded-bottom-page padded-top'>
                <div ref={ref} className='readOnlyContent' />
            </div>
        </Page>
    );
};

export default ScenesRoute;
