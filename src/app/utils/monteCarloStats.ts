/**
 * Sampling and summary helpers for the FCFE Monte Carlo route. Same distributions,
 * percentiles and histogram as /api/monte-carlo (FCFF), so both popouts read alike.
 * `rand` is injectable so tests can be deterministic.
 */
export function generateRandomValue(distributionType: string, params: any, rand: () => number = Math.random): number {
    switch (distributionType) {
        case "Normal": {
            const z = Math.sqrt(-2.0 * Math.log(1 - rand())) * Math.cos(2.0 * Math.PI * rand());
            return z * params.stdDev + params.mean;
        }
        case "Uniform":
            return params.min + rand() * (params.max - params.min);
        case "Triangular": {
            const u = rand();
            const f = (params.mode - params.min) / (params.max - params.min);
            return u < f
                ? params.min + Math.sqrt(u * (params.max - params.min) * (params.mode - params.min))
                : params.max - Math.sqrt((1 - u) * (params.max - params.min) * (params.max - params.mode));
        }
        case "Logistic": {
            const u = Math.min(Math.max(rand(), 1e-12), 1 - 1e-12);
            return params.location + params.scale * Math.log(u / (1 - u));
        }
        case "Exponential":
            return -Math.log(1 - rand()) / params.rate;
        case "Lognormal": {
            const z = Math.sqrt(-2.0 * Math.log(1 - rand())) * Math.cos(2.0 * Math.PI * rand());
            return Math.exp(params.mu + params.sigma * z);
        }
        case "Min Extreme":
            return params.location - params.scale * Math.log(-Math.log(Math.min(Math.max(rand(), 1e-12), 1 - 1e-12)));
        default:
            return 0;
    }
}

export function calculatePercentiles(values: number[], percentiles = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
    const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (sorted.length === 0) return percentiles.map((p) => ({ percentile: p, value: 0 }));
    return percentiles.map((p) => {
        const index = (p / 100) * (sorted.length - 1);
        const lo = Math.floor(index);
        const hi = Math.ceil(index);
        const value = lo === hi ? sorted[lo] : sorted[lo] * (1 - (index - lo)) + sorted[hi] * (index - lo);
        return { percentile: p, value };
    });
}

export function calculateHistogram(values: number[], numBins = 20) {
    const finite = values.filter((v) => Number.isFinite(v));
    if (finite.length === 0) return [];
    let min = Math.min(...finite.slice(0, 1));
    let max = min;
    for (const v of finite) {
        if (v < min) min = v;
        if (v > max) max = v;
    }
    if (min === max) {
        min -= 0.5;
        max += 0.5;
    }
    const binWidth = (max - min) / numBins;
    const bins = Array.from({ length: numBins }, (_, i) => ({ x: min + i * binWidth + binWidth / 2, frequency: 0 }));
    for (const v of finite) {
        bins[Math.min(Math.floor((v - min) / binWidth), numBins - 1)].frequency++;
    }
    return bins;
}

export function summarize(results: number[]) {
    const valid = results.filter((r) => Number.isFinite(r)).sort((a, b) => a - b);
    const n = valid.length;
    return {
        percentiles: calculatePercentiles(valid),
        histogram: calculateHistogram(valid),
        mean: n > 0 ? valid.reduce((s, v) => s + v, 0) / n : 0,
        median: n > 0 ? (n % 2 === 0 ? (valid[n / 2 - 1] + valid[n / 2]) / 2 : valid[Math.floor(n / 2)]) : 0,
        min: n > 0 ? valid[0] : 0,
        max: n > 0 ? valid[n - 1] : 0,
        validCount: n,
        invalidCount: results.length - n,
    };
}
