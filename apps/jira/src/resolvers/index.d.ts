export declare function decisionDriftCheckTrigger(payload: {
    event: string;
    issueKey?: string;
    prNumber?: number;
}): Promise<{
    success: boolean;
    driftResults: number;
}>;
export declare const handler: (...args: any[]) => Promise<any>;
//# sourceMappingURL=index.d.ts.map