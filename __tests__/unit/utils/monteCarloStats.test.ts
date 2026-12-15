import { describe, it, expect } from 'vitest';
import { generateRandomValue, calculatePercentiles, calculateHistogram, summarize } from '@/app/utils/monteCarloStats';

/** Deterministic uniform source cycling through fixed values. */
const seq = (...xs: number[]) => {
    let i = 0;
    return () => xs[i++ % xs.length];
};

describe('monteCarloStats', () => {
    it('uniform, triangular and exponential draws map u correctly', () => {
        expect(generateRandomValue('Uniform', { min: 2, max: 6 }, seq(0.25))).toBe(3);
        // triangular(0, 1, 2) at u = 0.5 is the mode
        expect(generateRandomValue('Triangular', { min: 0, mode: 1, max: 2 }, seq(0.5))).toBeCloseTo(1, 12);
        expect(generateRandomValue('Exponential', { rate: 2 }, seq(0.5))).toBeCloseTo(Math.log(2) / 2, 12);
        expect(generateRandomValue('Unknown', {}, seq(0.5))).toBe(0);
    });

    it('normal draws have the requested mean and sd (large sample)', () => {
        const xs = Array.from({ length: 200_000 }, () => generateRandomValue('Normal', { mean: 5, stdDev: 0.5 }));
        const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
        const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / xs.length);
        expect(mean).toBeCloseTo(5, 1);
        expect(sd).toBeCloseTo(0.5, 1);
        expect(xs.every(Number.isFinite)).toBe(true); // u = 0 can't produce -Infinity
    });

    it('percentiles interpolate and ignore non-finite values', () => {
        const p = calculatePercentiles([4, 1, 3, 2, NaN, Infinity], [0, 50, 100]);
        expect(p).toEqual([{ percentile: 0, value: 1 }, { percentile: 50, value: 2.5 }, { percentile: 100, value: 4 }]);
    });

    it('histogram counts every finite value once', () => {
        const h = calculateHistogram([1, 2, 2, 3, NaN], 4);
        expect(h.reduce((s, b) => s + b.frequency, 0)).toBe(4);
        expect(calculateHistogram([])).toEqual([]);
        expect(calculateHistogram([7, 7])[0].frequency + calculateHistogram([7, 7]).slice(1).reduce((s, b) => s + b.frequency, 0)).toBe(2);
    });

    it('summarize reports valid and invalid counts', () => {
        const s = summarize([3, 1, 2, NaN]);
        expect(s.median).toBe(2);
        expect(s.mean).toBe(2);
        expect([s.min, s.max]).toEqual([1, 3]);
        expect([s.validCount, s.invalidCount]).toEqual([3, 1]);
    });
});
