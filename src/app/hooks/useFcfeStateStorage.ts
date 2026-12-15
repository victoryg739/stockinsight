import { FCFE_MODEL_VERSION } from "../constants/fcfeStates";
import type { FcfeField, FcfeOptions, FcfeDataNotes, FcfeManualEdits } from "../constants/fcfeStates";

// Separate prefix from the FCFF page ("fcff_state_") so the two pages never read each other's state.
const STORAGE_KEY_PREFIX = "fcfe_state_";

export interface FcfeStoredState {
    version: number;
    symbol: string;
    inputs: FcfeField[];
    fetchedInputs: FcfeField[];
    stockInfo: any[];
    countryOptions: string;
    industryOptions: string;
    options: FcfeOptions;
    dataNotes: FcfeDataNotes;
    manualEdits: FcfeManualEdits;
}

export function saveFcfeState(symbol: string, state: Omit<FcfeStoredState, "version">): void {
    if (typeof window === "undefined") return;
    try {
        sessionStorage.setItem(STORAGE_KEY_PREFIX + symbol.toUpperCase(), JSON.stringify({ ...state, version: FCFE_MODEL_VERSION }));
    } catch {
        // sessionStorage full or unavailable
    }
}

/** The stored state for a symbol, or null if there is none or it is from another version of the model. */
export function loadFcfeState(symbol: string): FcfeStoredState | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY_PREFIX + symbol.toUpperCase());
        const state = raw ? (JSON.parse(raw) as FcfeStoredState) : null;
        return state && state.version === FCFE_MODEL_VERSION ? state : null;
    } catch {
        return null;
    }
}
