import React from 'react'; import { createRoot } from 'react-dom/client';
import { ReactFlow, Background, Controls } from '@xyflow/react'; import '@xyflow/react/dist/style.css';
const nodes=[{id:'a',position:{x:0,y:0},data:{label:'payment-processing-service'}},{id:'b',position:{x:200,y:100},data:{label:'ledger-service'}}];
const edges=[{id:'e',source:'a',target:'b',label:'depends_on'}];
createRoot(document.getElementById('root')).render(<div style={{height:400}}><ReactFlow nodes={nodes} edges={edges}><Background/><Controls/></ReactFlow></div>);
