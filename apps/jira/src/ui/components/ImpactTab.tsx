import React, { useState } from 'react';
import Button from '@atlaskit/button/new';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import { token } from '@atlaskit/tokens';
import type { UiDecision, UiGraphData } from '../theme/styles';
import { GateAEvaluatorView } from './GateAEvaluatorView';
import { GraphVisualization } from './GraphVisualization';
import { PullRequestAnalyzer } from './PullRequestAnalyzer';
import { WhatIfSimulator } from './WhatIfSimulator';

interface ImpactTabProps {
  readonly graphData: UiGraphData;
  readonly decisions: readonly UiDecision[];
  readonly rovoEnabled: boolean | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onRefresh: () => void;
}

export function ImpactTab({
  graphData,
  decisions,
  rovoEnabled,
  loading,
  error,
  onOpenDecision,
  onRefresh,
}: ImpactTabProps) {
  const [subTab, setSubTab] = useState(0);

  const handleCheckImpactPrimary = () => {
    setSubTab(0);
    window.setTimeout(() => {
      document.getElementById('check-impact-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}>
      {/* Screen purpose + one primary action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: token('space.150', '12px'),
        }}
      >
        <p style={{ margin: 0, fontSize: '14px', color: token('color.text.subtle') }}>
          See how services and decisions connect, and check what a change or pull request would affect.
        </p>
        <Button appearance="primary" onClick={handleCheckImpactPrimary}>
          Check impact
        </Button>
      </div>

      <Tabs
        id="archon-impact-subtabs"
        shouldUnmountTabPanelOnChange
        selected={subTab}
        onChange={(idx) => setSubTab(idx)}
      >
        <TabList>
          <Tab>Dependency map & Check impact</Tab>
          <Tab>Jira issue & PR diff check</Tab>
        </TabList>

        <TabPanel>
          <div
            style={{
              width: '100%',
              paddingTop: token('space.200', '16px'),
              display: 'flex',
              flexDirection: 'column',
              gap: token('space.300', '24px'),
            }}
          >
            <GraphVisualization
              graphData={graphData}
              decisions={decisions}
              onOpenDecision={onOpenDecision}
              onRefresh={onRefresh}
              loading={loading}
              error={error}
            />
            <WhatIfSimulator
              decisions={decisions}
              graphData={graphData}
              onRefresh={onRefresh}
              loading={loading}
              error={error}
            />
          </div>
        </TabPanel>

        <TabPanel>
          <div
            style={{
              width: '100%',
              paddingTop: token('space.200', '16px'),
              display: 'flex',
              flexDirection: 'column',
              gap: token('space.300', '24px'),
            }}
          >
            <GateAEvaluatorView
              graphData={graphData}
              rovoEnabled={rovoEnabled}
              onRefreshOverview={onRefresh}
            />
            <PullRequestAnalyzer rovoEnabled={rovoEnabled} />
          </div>
        </TabPanel>
      </Tabs>
    </div>
  );
}
