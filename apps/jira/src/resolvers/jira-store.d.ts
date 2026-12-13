import { GovernanceEngineStore } from '@decision-intelligence/engine';
export declare function loadStore(): Promise<GovernanceEngineStore>;
export declare function saveStore(store: GovernanceEngineStore): Promise<void>;
export declare function fetchIssue(key: string): Promise<{
    issueKey: string;
    summary: string;
    description: string;
    issueType: any;
    status: any;
    assignee: any;
    labels: string[];
    components: any;
    changedFiles: string[];
    linkedPRs: string[];
    created: string;
    done: boolean;
}>;
//# sourceMappingURL=jira-store.d.ts.map