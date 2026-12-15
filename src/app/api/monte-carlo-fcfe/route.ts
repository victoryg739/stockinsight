import { NextRequest, NextResponse } from 'next/server';
import { valueFcfe, ValueMap } from '../../utils/fcfeModel';
import { generateRandomValue, summarize } from '../../utils/monteCarloStats';
import { DEFAULT_FCFE_OPTIONS, FCFE_VARIABLE_INPUT_IDS, FCFE_VARIABLE_FETCHED_IDS, FcfeOptions } from '../../constants/fcfeStates';

const MAX_ITERATIONS = 1_000_000;

const numericMap = (m: unknown): ValueMap => {
    const out: ValueMap = {};
    if (m && typeof m === 'object') {
        for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
            const n = Number(v);
            if (Number.isFinite(n)) out[k] = n;
        }
    }
    return out;
};

/**
 * Monte Carlo for the FCFE page. Same request/response shape as /api/monte-carlo,
 * plus `fcfe: { inputs, fetchedInputs, options }`, the page's full state. Each
 * iteration draws the enabled variables and re-runs the FCFE Ginzu valuation.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
    try {
        const body = await req.json();
        const numIterations = Number(body?.numIterations);
        if (!Number.isInteger(numIterations) || numIterations < 1) {
            return NextResponse.json({ error: 'numIterations must be a positive whole number.' }, { status: 400 });
        }
        if (numIterations > MAX_ITERATIONS) {
            return NextResponse.json(
                { error: `Number of iterations exceeds the maximum limit of ${MAX_ITERATIONS.toLocaleString()}.` },
                { status: 400 },
            );
        }

        const baseInputs = numericMap(body?.fcfe?.inputs);
        const baseFetched = numericMap(body?.fcfe?.fetchedInputs);
        const options: FcfeOptions = { ...DEFAULT_FCFE_OPTIONS, ...(body?.fcfe?.options ?? {}) };
        const variables: any[] = Array.isArray(body?.variables) ? body.variables.filter((v: any) => v?.enabled) : [];

        const results: number[] = new Array(numIterations);
        for (let i = 0; i < numIterations; i++) {
            const inputs = { ...baseInputs };
            const fetched = { ...baseFetched };
            for (const v of variables) {
                const draw = generateRandomValue(v.distributionType, v.distributionParams);
                if (FCFE_VARIABLE_INPUT_IDS.includes(v.id)) inputs[v.id] = draw;
                else if (FCFE_VARIABLE_FETCHED_IDS.includes(v.id)) fetched[v.id] = draw;
            }
            results[i] = valueFcfe(inputs, fetched, options).valuePerShare;
        }

        return NextResponse.json(summarize(results));
    } catch (error) {
        console.error('Error in FCFE Monte Carlo simulation:', error);
        return NextResponse.json({ error: 'Failed to run simulation' }, { status: 500 });
    }
}
