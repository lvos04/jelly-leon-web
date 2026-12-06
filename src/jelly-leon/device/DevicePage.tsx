/**
 * Jelly Leon: de route-pagina van "Dit apparaat" (W4, route `#/jellyleon/apparaat`, haak H-ROUTE / JLW-0010).
 * Een dunne React-schil in de upstream-`Page`; het scherm zelf is {@link DevicePage} (DOM, upstream-opmaak).
 */
import React, { type FC, useEffect, useRef } from 'react';

import confirm from 'components/confirm/confirm';
import Page from 'components/Page';
import { playbackManager } from 'components/playback/playbackmanager';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import Events from 'utils/events';

import { sendProbeReport } from 'jelly-leon/deviceProfile/api';
import { invalidateAdvice } from 'jelly-leon/deviceProfile/deviceProfileHook';
import { collectProbeReport, detectProbeLayout } from 'jelly-leon/deviceProfile/probe';
import { resolveClientRole, setOfficialAppAdviceOptIn } from 'jelly-leon/deviceProfile/role';
import type { ApiClientLike } from 'jelly-leon/deviceProfile/types';
import { openDialog } from 'jelly-leon/recommendations/dialog';

import { DevicePage } from './page';
import { DEVICE_STRINGS as S } from './strings';
import type { EventsLike, ManagerLike } from './trial';
import './device.scss';

const DeviceRoute: FC = () => {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const apiClient = ServerConnections.currentApiClient();
        if (!ref.current || !apiClient) return;
        const nativeShell = (window as { NativeShell?: unknown }).NativeShell;
        const role = resolveClientRole(nativeShell);
        const version = apiClient.appVersion?.() || '';
        void new DevicePage(ref.current, {
            apiClient,
            userId: apiClient.getCurrentUserId(),
            role,
            deviceId: apiClient.deviceId?.() || 'default',
            probeSupported: typeof navigator !== 'undefined' && typeof navigator.mediaCapabilities?.decodingInfo === 'function', /* eslint-disable-line compat/compat */
            collectProbe: () => collectProbeReport({
                clientName: apiClient.appName?.() || 'Jellyfin Web',
                clientVersion: version,
                role,
                layout: detectProbeLayout(nativeShell)
            }),
            sendProbe: report => sendProbeReport(apiClient as unknown as ApiClientLike, report),
            confirm: text => confirm(text).then(() => true, () => false),
            openDialog,
            manager: playbackManager as unknown as ManagerLike,
            events: Events as unknown as EventsLike,
            invalidateAdvice,
            setLocalOptIn: setOfficialAppAdviceOptIn
        }).load();
    }, []);

    return (
        <Page
            id='jlDevicePage'
            className='libraryPage userPreferencesPage noSecondaryNavPage mainAnimatedPage'
            title={S.title}
        >
            <div className='padded-left padded-right padded-bottom-page padded-top'>
                <div ref={ref} className='readOnlyContent' />
            </div>
        </Page>
    );
};

export default DeviceRoute;
