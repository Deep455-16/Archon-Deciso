export declare function askSearch(p: any): Promise<{
    results: any;
}>;
export declare function askDecision(p: any): Promise<{
    decision: string | import("@decision-intelligence/engine").DecisionRecord;
}>;
export declare function askTicket(p: any): Promise<{
    verdict: any;
    findings: any;
}>;
export declare function askWhatIf(p: any): Promise<any>;
//# sourceMappingURL=actions.d.ts.map