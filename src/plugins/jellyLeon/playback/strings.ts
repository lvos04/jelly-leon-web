/* eslint-disable @typescript-eslint/naming-convention -- sleutels volgen de waarden uit de server-API (E5) */
/**
 * Jelly Leon: teksten van de afspeelplugin (B03-065, B03-067; bouwplan B03 §F5.6.1 W1, W2 en W3).
 * Eigen stringbestand: de upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */
export const PB_STRINGS = {
    // W3: melding bij een echte terugval.
    fallbackToast: 'Direct afspelen lukte niet op dit apparaat. Jelly Leon zet het nu om en onthoudt dit voor dit soort bestanden.',
    details: 'Details',
    wrong: 'Dit klopt niet',
    feedbackSent: 'Bedankt, je melding is verstuurd.',
    // W1: kwaliteitslabel in de OSD (alleen bij afwijking van het origineel, BG-29 a).
    labels: {
        hdrToSdrGpu: 'HDR → SDR omgezet (GPU)',
        dolbyVisionToHdr10: 'Dolby Vision → HDR10',
        subtitleBurnedIn: 'Ondertitel ingebrand',
        unknown: 'Kwaliteit onbekend'
    },
    // W2: blok "Jelly Leon" in Playback Info.
    info: {
        title: 'Jelly Leon',
        loading: 'Gegevens ophalen…',
        error: 'Uitleg nu niet op te halen',
        role: 'Rol van deze client',
        method: 'Methode',
        fallbackFrom: 'Teruggevallen van',
        reasons: 'Redenen',
        rules: 'Toegepaste regels',
        node: 'Node',
        routing: 'Routering',
        workClass: 'Werkklasse',
        audio: 'Geluid',
        subtitles: 'Ondertitels',
        bandwidth: 'Bandbreedte'
    },
    roles: {
        jelly_leon_web: 'Jelly Leon-web',
        jelly_leon_app: 'Jelly Leon-app',
        official_app_serverweb: 'officiële app — profiel ongewijzigd',
        stock_native: 'standaard client',
        unknown: 'onbekend'
    } as Record<string, string>,
    methods: {
        DirectPlay: 'Direct afspelen',
        DirectStream: 'Direct streamen',
        Transcode: 'Omzetten'
    } as Record<string, string>,
    nodes: {
        uhd770_class: 'UHD 770-klasse',
        a310_class: 'A310-klasse',
        single_node: 'één node',
        software: 'software',
        stock: 'één apparaat (stock-image)',
        unknown: 'Node onbekend (assistent niet uitgevoerd)'
    } as Record<string, string>,
    routing: {
        planned: 'gepland',
        passthrough: 'standaardgedrag'
    } as Record<string, string>,
    audio: {
        direct: 'origineel',
        transcode: 'omgezet'
    } as Record<string, string>,
    subtitles: {
        External: 'apart, niet ingebrand',
        Encode: 'ingebrand'
    } as Record<string, string>,
    lastMeasurement: 'laatste meting'
} as const;
/* eslint-enable @typescript-eslint/naming-convention */
