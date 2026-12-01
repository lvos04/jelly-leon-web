/**
 * Jelly Leon: extra items in het Modern-SyncPlay-menu (B03-024, bouwplan B03 §F1.6.1 W1 en W4), geladen door de haak
 * `syncplay.menu` (JLW-0006) via het render-slot `JlHookSlot` van de haakmodule.
 *
 * Toestanden (W1): **laden** → één grijs item met spinner; capabilities 404/501 (module uit of plugin ontbreekt) → niets,
 * alleen de upstream-items; **fout** (ook een fout in deze code) → niets + één upstream-toast. Alleen in een groep.
 * Nu één item, *Deelnemers en synchronisatie* (W4, route `groups/{id}/diagnostics`); de andere items van W1 horen bij
 * functies die de server nog niet aanbiedt (uitnodigen, zichtbaarheid, volgen, reacties) en volgen met die stappen.
 */
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Groups from '@mui/icons-material/Groups';
import type { ApiClient } from 'jellyfin-apiclient';
import React, { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import toast from 'components/toast/toast';
import type { JlHookContext } from 'jelly-leon/hooks';

import { getCapabilities, getDiagnostics, type DiagnosticsParticipant, type WatchCapabilities } from './api';
import { WT_STRINGS } from './strings';

interface MenuContext {
    open?: boolean;
    isSyncPlayEnabled?: boolean;
    currentGroup?: { GroupId?: string | null } | null;
    onMenuClose?: () => void;
    apiClient?: ApiClient | null;
}

/** Kleinste afstand tussen twee meldingen "niet bereikbaar", zodat elk openen van het menu niet opnieuw meldt. */
export const UNREACHABLE_TOAST_INTERVAL_MS = 5 * 60_000;
let lastUnreachableToastAt = -Infinity;

function toastUnreachable(): void {
    const now = Date.now();
    if (now - lastUnreachableToastAt < UNREACHABLE_TOAST_INTERVAL_MS) return;
    lastUnreachableToastAt = now;
    toast(WT_STRINGS.unreachable);
}

/** Alleen voor proeven: zet de begrenzing van de melding terug. */
export function resetUnreachableToast(): void {
    lastUnreachableToastAt = -Infinity;
}

type MenuState = { kind: 'loading' } | { kind: 'hidden' } | { kind: 'on', capabilities: WatchCapabilities };

function Unknown() {
    return <span title={WT_STRINGS.notMeasured}>{WT_STRINGS.unknownValue}</span>;
}

function driftP95(drift: DiagnosticsParticipant['drift_ms']): number | undefined {
    if (typeof drift === 'number') return drift;
    return typeof drift?.p95 === 'number' ? drift.p95 : undefined;
}

function playLabel(method: string | undefined): string | undefined {
    if (method === 'DirectPlay' || method === 'DirectStream') return WT_STRINGS.playDirect;
    if (method === 'Transcode') return WT_STRINGS.playTranscode;
    return undefined;
}

/** Eén regel per deelnemer; elk onbekend veld is "—" met de uitleg "nog niet gemeten". Namen als tekst (React). */
function ParticipantRow({ participant }: Readonly<{ participant: DiagnosticsParticipant }>) {
    const network = WT_STRINGS.network[participant.network ?? 'onbekend'] ?? WT_STRINGS.network.onbekend;
    const ping = typeof participant.ping_ms === 'number' ? `${participant.ping_ms} ms` : undefined;
    const drift = driftP95(participant.drift_ms);
    const play = playLabel(participant.play_method);
    const self = participant.is_self ? ' ' + WT_STRINGS.you : '';
    const name = (participant.display_name ?? WT_STRINGS.unknownValue) + self;
    return (
        <ListItem disableGutters>
            <ListItemText
                primary={name}
                secondary={
                    <>
                        {WT_STRINGS.columnNetwork}: {network} · {WT_STRINGS.columnPing}: {ping ?? <Unknown />}
                        {' · '}{WT_STRINGS.columnDrift}: {drift === undefined ? <Unknown /> : `${drift} ms`}
                        {' · '}{WT_STRINGS.columnPlayback}: {play ?? <Unknown />}
                    </>
                }
            />
        </ListItem>
    );
}

export function ParticipantsDialog({ apiClient, groupId, decoratorActive, onClose }: Readonly<{
    apiClient: ApiClient;
    groupId: string;
    decoratorActive: boolean;
    onClose: () => void;
}>) {
    const [ participants, setParticipants ] = useState<DiagnosticsParticipant[] | null | 'error'>(null);

    useEffect(() => {
        let active = true;
        getDiagnostics(apiClient, groupId).then(result => {
            if (active) setParticipants(Array.isArray(result?.participants) ? result.participants : []);
        }, () => {
            if (active) setParticipants('error');
        });
        return () => {
            active = false;
        };
    }, [ apiClient, groupId ]);

    // Een naam kan twee keer voorkomen (zelfde gebruiker op twee apparaten): sleutel = naam + volgnummer van die naam.
    const keyed = useMemo(() => {
        if (!Array.isArray(participants)) return [];
        const seen = new Map<string, number>();
        return participants.map(p => {
            const name = p.display_name ?? '';
            const n = (seen.get(name) ?? 0) + 1;
            seen.set(name, n);
            return { key: `${name}#${n}`, participant: p };
        });
    }, [ participants ]);

    let body: ReactNode;
    if (participants === null) {
        body = <CircularProgress size={24} aria-label={WT_STRINGS.loading} />;
    } else if (participants === 'error') {
        body = <Alert severity='warning'>{WT_STRINGS.loadFailed}</Alert>;
    } else if (keyed.length === 0) {
        body = WT_STRINGS.noParticipants;
    } else {
        body = (
            <List dense>
                {keyed.map(k => <ParticipantRow key={k.key} participant={k.participant} />)}
            </List>
        );
    }

    return (
        <Dialog open onClose={onClose} aria-labelledby='jl-wt-participants-title' fullWidth maxWidth='sm'>
            <DialogTitle id='jl-wt-participants-title'>{WT_STRINGS.dialogTitle}</DialogTitle>
            <DialogContent>
                {!decoratorActive && <Alert severity='info' sx={{ marginBottom: 2 }}>{WT_STRINGS.decoratorInactive}</Alert>}
                {body}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{WT_STRINGS.close}</Button>
            </DialogActions>
        </Dialog>
    );
}

function WatchTogetherMenuItems({ ctx }: Readonly<{ ctx: MenuContext }>) {
    const { open, isSyncPlayEnabled, currentGroup, onMenuClose, apiClient } = ctx;
    const groupId = currentGroup?.GroupId ?? undefined;
    const [ state, setState ] = useState<MenuState>({ kind: 'hidden' });
    const [ dialogOpen, setDialogOpen ] = useState(false);

    useEffect(() => {
        if (!open || !isSyncPlayEnabled || !apiClient) return;
        let active = true;
        setState({ kind: 'loading' });
        getCapabilities(apiClient).then(result => {
            if (!active) return;
            if (result.kind === 'on') {
                setState({ kind: 'on', capabilities: result.capabilities });
            } else {
                setState({ kind: 'hidden' });
                if (result.kind === 'unknown') toastUnreachable();
            }
        }, () => {
            if (active) setState({ kind: 'hidden' });
        });
        return () => {
            active = false;
        };
    }, [ open, isSyncPlayEnabled, apiClient ]);

    const closeDialog = useCallback(() => setDialogOpen(false), []);
    const openDialog = useCallback(() => {
        setDialogOpen(true);
        onMenuClose?.();
    }, [ onMenuClose ]);

    const inGroup = Boolean(isSyncPlayEnabled && groupId);
    return (
        <>
            {inGroup && state.kind === 'loading' && (
                <MenuItem disabled>
                    <ListItemIcon><CircularProgress size={20} /></ListItemIcon>
                    <ListItemText primary={WT_STRINGS.menuLoading} />
                </MenuItem>
            )}
            {inGroup && state.kind === 'on' && (
                <MenuItem onClick={openDialog}>
                    <ListItemIcon><Groups /></ListItemIcon>
                    <ListItemText primary={WT_STRINGS.menuParticipants} />
                </MenuItem>
            )}
            {dialogOpen && apiClient && groupId && state.kind === 'on' && (
                <ParticipantsDialog
                    apiClient={apiClient}
                    groupId={groupId}
                    decoratorActive={state.capabilities.decorator_active !== false}
                    onClose={closeDialog}
                />
            )}
        </>
    );
}

/** Eigen foutgrens: een fout in deze items geeft één toast en verder niets; het upstream-menu blijft werken. */
class WatchTogetherBoundary extends Component<{ ctx: MenuContext }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch() {
        try {
            toastUnreachable();
        } catch {
            // De toast mag het menu ook niet breken.
        }
    }

    render() {
        return this.state.failed ? null : <WatchTogetherMenuItems ctx={this.props.ctx} />;
    }
}

export default function SyncPlayMenuSlot({ ctx }: Readonly<{ ctx: JlHookContext }>) {
    return (
        <WatchTogetherBoundary ctx={ctx as MenuContext} />
    );
}
