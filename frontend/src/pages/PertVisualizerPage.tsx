import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import dagre from '@dagrejs/dagre';
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Connection,
  type Edge as FlowEdge,
  type Node as FlowNode,
  type NodeProps,
} from '@xyflow/react';
import { GitCommitHorizontal, Lock, Plus, Trash2, X } from 'lucide-react';
import AppLayout from '../layouts/AppLayout';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  createObjective,
  createPertEdge,
  createPertNode,
  deleteObjective,
  deletePertEdge,
  deletePertNode,
  fetchGroupObjectives,
  fetchPertGraph,
  updateObjective,
  updatePertNode,
} from '../lib/api';
import type { PertGraphResponse, PertNode, PertObjective } from '../types/api';

const NODE_WIDTH = 240;
const NODE_HEIGHT = 128;

interface PertFlowNodeData extends Record<string, unknown> {
  pertNode: PertNode;
  onSelect: (node: PertNode) => void;
}

function PertNodeCard({ data }: NodeProps<FlowNode<PertFlowNodeData>>) {
  const n = data.pertNode;
  const critical = Boolean(n.is_critical);

  return (
    <div
      onClick={() => data.onSelect(n)}
      className={`w-[240px] rounded-md border bg-surface px-3 py-2.5 shadow-sm cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
        critical ? 'border-accent ring-1 ring-accent/40' : 'border-hairline hover:border-stone-400'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        onClick={(e) => e.stopPropagation()}
        className="!bg-accent !w-3.5 !h-3.5 !border-2 !border-white hover:!scale-125 transition-transform !cursor-crosshair"
      />
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs font-semibold text-ink truncate" title={n.title}>
          {n.title}
        </div>
        <span
          className={`shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded ${
            critical
              ? 'bg-teal-50 text-accent border border-teal-200 font-semibold'
              : 'bg-mutedSurface text-inkMuted border border-hairline'
          }`}
        >
          t={n.expected_time}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-2 gap-y-1 mt-2 pt-2 border-t border-hairline text-[10px] font-mono text-inkMuted">
        <div>ES: {n.earliest_start ?? 0}</div>
        <div>EF: {n.earliest_finish ?? 0}</div>
        <div>LS: {n.latest_start ?? 0}</div>
        <div>LF: {n.latest_finish ?? 0}</div>
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono">
        <span className={critical ? 'text-accent font-semibold' : 'text-inkMuted'}>
          Slack: {n.slack ?? 0}
        </span>
        {critical && <span className="text-accent uppercase tracking-wider">Critical</span>}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        onClick={(e) => e.stopPropagation()}
        className="!bg-accent !w-3.5 !h-3.5 !border-2 !border-white hover:!scale-125 transition-transform !cursor-crosshair"
      />
    </div>
  );
}

const nodeTypes = { pertNode: PertNodeCard };

function buildDagreLayout(
  graph: PertGraphResponse,
  onSelectNode: (node: PertNode) => void
): { flowNodes: FlowNode<PertFlowNodeData>[]; flowEdges: FlowEdge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 70 });

  graph.nodes.forEach((n) => {
    g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  });
  graph.edges.forEach((e) => {
    g.setEdge(e.predecessor, e.successor);
  });

  dagre.layout(g);

  const criticalEdgeKeys = new Set<string>();
  for (let i = 0; i < graph.critical_path.length - 1; i++) {
    criticalEdgeKeys.add(`${graph.critical_path[i].id}->${graph.critical_path[i + 1].id}`);
  }

  const flowNodes: FlowNode<PertFlowNodeData>[] = graph.nodes.map((n) => {
    const pos = g.node(n.id) || { x: 0, y: 0 };
    return {
      id: n.id,
      type: 'pertNode',
      position: { x: pos.x - NODE_WIDTH / 2, y: pos.y - NODE_HEIGHT / 2 },
      data: { pertNode: n, onSelect: onSelectNode },
    };
  });

  const flowEdges: FlowEdge[] = graph.edges.map((e) => {
    const isCritical = criticalEdgeKeys.has(`${e.predecessor}->${e.successor}`);
    return {
      id: e.id,
      source: e.predecessor,
      target: e.successor,
      animated: isCritical,
      style: {
        stroke: isCritical ? '#0F766E' : '#94A3B8',
        strokeWidth: isCritical ? 2.5 : 1.5,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: isCritical ? '#0F766E' : '#94A3B8',
      },
    };
  });

  return { flowNodes, flowEdges };
}

export default function PertVisualizerPage() {
  const { groupId: paramGroupId } = useParams<{ groupId?: string }>();
  const { activeGroupId, setActiveGroupId } = useAuth();
  const targetGroupId = paramGroupId || activeGroupId;

  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [objectives, setObjectives] = useState<PertObjective[]>([]);
  const [selectedObjectiveId, setSelectedObjectiveId] = useState('');
  const [graph, setGraph] = useState<PertGraphResponse | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [connectingEdge, setConnectingEdge] = useState(false);

  // Canvas left-click quick-create menu state
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const [paneMenu, setPaneMenu] = useState<{
    x: number;
    y: number;
    mode: 'menu' | 'custom';
  } | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDesc, setQuickDesc] = useState('');
  const [quickOpt, setQuickOpt] = useState('1');
  const [quickLikely, setQuickLikely] = useState('2');
  const [quickPess, setQuickPess] = useState('4');
  const [creatingFromMenu, setCreatingFromMenu] = useState(false);

  // Objective form
  const [objName, setObjName] = useState('');
  const [objDesc, setObjDesc] = useState('');
  const [editingObjective, setEditingObjective] = useState<PertObjective | null>(null);

  // Node form (create or edit)
  const [editingNode, setEditingNode] = useState<PertNode | null>(null);
  const [nodeTitle, setNodeTitle] = useState('');
  const [nodeDesc, setNodeDesc] = useState('');
  const [optTime, setOptTime] = useState('1');
  const [likelyTime, setLikelyTime] = useState('2');
  const [pessTime, setPessTime] = useState('4');

  // Edge form
  const [predId, setPredId] = useState('');
  const [succId, setSuccId] = useState('');

  useEffect(() => {
    if (paramGroupId && paramGroupId !== activeGroupId) {
      setActiveGroupId(paramGroupId);
    }
  }, [paramGroupId, activeGroupId, setActiveGroupId]);

  const loadGraph = useCallback(async (objectiveId: string) => {
    if (!objectiveId) {
      setGraph(null);
      return;
    }
    try {
      const data = await fetchPertGraph(objectiveId);
      setGraph(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDenied(true);
        setGraph(null);
      } else {
        setError(err instanceof ApiError ? err.message : 'Failed to load PERT graph.');
      }
    }
  }, []);

  const loadObjectives = useCallback(async () => {
    if (!targetGroupId) {
      setLoading(false);
      setObjectives([]);
      setGraph(null);
      return;
    }
    setLoading(true);
    setAccessDenied(false);
    setError('');
    try {
      const list = await fetchGroupObjectives(targetGroupId);
      setObjectives(list);
      const nextId =
        selectedObjectiveId && list.some((o) => o.id === selectedObjectiveId)
          ? selectedObjectiveId
          : list[0]?.id || '';
      setSelectedObjectiveId(nextId);
      if (nextId) {
        await loadGraph(nextId);
      } else {
        setGraph(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDenied(true);
        setObjectives([]);
        setGraph(null);
      } else {
        setError(err instanceof ApiError ? err.message : 'Failed to load PERT objectives.');
      }
    } finally {
      setLoading(false);
    }
  }, [targetGroupId, selectedObjectiveId, loadGraph]);

  useEffect(() => {
    loadObjectives();
  }, [loadObjectives]);

  const resetNodeForm = () => {
    setEditingNode(null);
    setNodeTitle('');
    setNodeDesc('');
    setOptTime('1');
    setLikelyTime('2');
    setPessTime('4');
  };

  const handleSelectNodeForEdit = useCallback((node: PertNode) => {
    setEditingNode(node);
    setNodeTitle(node.title);
    setNodeDesc(node.description || '');
    setOptTime(String(node.optimistic_time));
    setLikelyTime(String(node.most_likely_time));
    setPessTime(String(node.pessimistic_time));
  }, []);

  const handleSaveObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetGroupId) return;
    setError('');
    try {
      if (editingObjective) {
        await updateObjective(editingObjective.id, {
          task_name: objName.trim(),
          description: objDesc.trim(),
        });
        setEditingObjective(null);
      } else {
        const created = await createObjective(targetGroupId, {
          task_name: objName.trim(),
          description: objDesc.trim(),
        });
        setSelectedObjectiveId(created.id);
      }
      setObjName('');
      setObjDesc('');
      await loadObjectives();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save objective.');
    }
  };

  const handleDeleteObjective = async (objectiveId: string) => {
    setError('');
    try {
      await deleteObjective(objectiveId);
      if (selectedObjectiveId === objectiveId) setSelectedObjectiveId('');
      await loadObjectives();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete objective.');
    }
  };

  const handleSaveNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedObjectiveId) return;
    const o = Number(optTime);
    const m = Number(likelyTime);
    const p = Number(pessTime);
    if (!(o <= m && m <= p) || o < 0) {
      setError('PERT estimates must satisfy: 0 <= optimistic_time <= most_likely_time <= pessimistic_time.');
      return;
    }

    setError('');
    try {
      if (editingNode) {
        await updatePertNode(editingNode.id, {
          title: nodeTitle.trim(),
          description: nodeDesc.trim(),
          optimistic_time: o,
          most_likely_time: m,
          pessimistic_time: p,
        });
      } else {
        await createPertNode(selectedObjectiveId, {
          title: nodeTitle.trim(),
          description: nodeDesc.trim(),
          optimistic_time: o,
          most_likely_time: m,
          pessimistic_time: p,
        });
      }
      resetNodeForm();
      await loadGraph(selectedObjectiveId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save node.');
    }
  };

  const handleDeleteNode = async (nodeId: string) => {
    if (!selectedObjectiveId) return;
    setError('');
    try {
      await deletePertNode(nodeId);
      if (editingNode?.id === nodeId) resetNodeForm();
      await loadGraph(selectedObjectiveId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete node.');
    }
  };

  const handleConnectEdge = useCallback(
    async (connection: Connection) => {
      if (!selectedObjectiveId || !connection.source || !connection.target) return;
      setError('');
      setNotice('');
      setConnectingEdge(true);
      try {
        await createPertEdge(selectedObjectiveId, connection.source, connection.target);
        await loadGraph(selectedObjectiveId);
        setNotice('Dependency edge created and PERT schedule updated.');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to create edge.');
      } finally {
        setConnectingEdge(false);
      }
    },
    [selectedObjectiveId, loadGraph]
  );

  const handlePaneLeftClick = useCallback(
    (event: React.MouseEvent) => {
      if (!selectedObjectiveId || !canvasWrapperRef.current) return;
      const rect = canvasWrapperRef.current.getBoundingClientRect();
      const rawX = event.clientX - rect.left;
      const rawY = event.clientY - rect.top;
      const clampedX = Math.max(12, Math.min(rawX, Math.max(12, rect.width - 280)));
      const clampedY = Math.max(12, Math.min(rawY, Math.max(12, rect.height - 290)));
      setPaneMenu({ x: clampedX, y: clampedY, mode: 'menu' });
      setQuickTitle('');
      setQuickDesc('');
      setQuickOpt('1');
      setQuickLikely('2');
      setQuickPess('4');
    },
    [selectedObjectiveId]
  );

  const handleQuickCreateNode = async (payload: {
    title: string;
    description?: string;
    optimistic_time: number;
    most_likely_time: number;
    pessimistic_time: number;
  }) => {
    if (!selectedObjectiveId) return;
    if (
      payload.optimistic_time < 0 ||
      !(payload.optimistic_time <= payload.most_likely_time && payload.most_likely_time <= payload.pessimistic_time)
    ) {
      setError('PERT estimates must satisfy: 0 <= optimistic_time <= most_likely_time <= pessimistic_time.');
      return;
    }

    setError('');
    setNotice('');
    setCreatingFromMenu(true);
    try {
      const created = await createPertNode(selectedObjectiveId, payload);
      setPaneMenu(null);
      await loadGraph(selectedObjectiveId);
      setNotice(`Created node "${created.title}".`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create node.');
    } finally {
      setCreatingFromMenu(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaneMenu(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCreateEdgeForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedObjectiveId || !predId || !succId) return;
    setError('');
    try {
      await createPertEdge(selectedObjectiveId, predId, succId);
      setPredId('');
      setSuccId('');
      await loadGraph(selectedObjectiveId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create dependency edge.');
    }
  };

  const handleDeleteEdge = async (edgeId: string) => {
    if (!selectedObjectiveId) return;
    setError('');
    try {
      await deletePertEdge(edgeId);
      await loadGraph(selectedObjectiveId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete edge.');
    }
  };

  const { flowNodes, flowEdges } = useMemo(() => {
    if (!graph) return { flowNodes: [], flowEdges: [] };
    return buildDagreLayout(graph, handleSelectNodeForEdit);
  }, [graph, handleSelectNodeForEdit]);

  if (accessDenied) {
    return (
      <AppLayout>
        <div className="max-w-lg mx-auto my-20 px-4">
          <div className="bg-surface border border-hairline rounded-lg p-8 text-center space-y-3">
            <div className="h-11 w-11 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-red-700">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold">Access Restricted: Group Members Only</h1>
            <p className="text-sm text-inkMuted">
              You are not a member of group <span className="font-mono">{targetGroupId}</span>. Join
              the group or switch to an authorized workspace.
            </p>
            <div className="pt-2">
              <Link
                to="/workspaces"
                className="inline-block px-4 py-2 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium"
              >
                Back to Workspaces
              </Link>
            </div>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 space-y-5 flex-1 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">PERT Critical-Path Visualizer</h1>
            <p className="text-xs font-mono text-inkMuted">
              Group: {targetGroupId || 'None selected'}
            </p>
          </div>
          {graph && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="px-2.5 py-1 rounded border border-hairline bg-surface">
                Duration: <strong>{graph.project_expected_duration}</strong>
              </span>
              <span className="px-2.5 py-1 rounded border border-hairline bg-surface">
                CP Variance: <strong>{graph.critical_path_variance}</strong>
              </span>
              <span className="px-2.5 py-1 rounded border border-hairline bg-surface">
                Std Dev: <strong>{graph.critical_path_std_dev}</strong>
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs animate-pop-in">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-md border border-teal-200 bg-teal-50 text-teal-800 text-xs flex items-center justify-between animate-pop-in">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-teal-700 hover:text-teal-900">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {!targetGroupId ? (
          <div className="bg-surface border border-hairline rounded-lg p-8 text-center text-sm text-inkMuted">
            Create or select a group in <Link to="/workspaces" className="text-accent underline">Workspaces</Link> to manage PERT graphs.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-[620px]">
            {/* Left Controls */}
            <aside className="lg:col-span-4 space-y-4">
              {/* Objectives */}
              <div className="bg-surface border border-hairline rounded-lg p-4 space-y-3">
                <h2 className="text-sm font-semibold">Objectives</h2>
                <form onSubmit={handleSaveObjective} className="space-y-2">
                  <input
                    type="text"
                    required
                    placeholder="Objective title (e.g. Launch MVP)"
                    value={objName}
                    onChange={(e) => setObjName(e.target.value)}
                    className="w-full rounded-md border border-hairline bg-canvas px-2.5 py-1.5 text-xs focus:outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    placeholder="Description (optional)"
                    value={objDesc}
                    onChange={(e) => setObjDesc(e.target.value)}
                    className="w-full rounded-md border border-hairline bg-canvas px-2.5 py-1.5 text-xs focus:outline-none focus:border-accent"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-accent hover:bg-accentHover text-white text-xs font-medium"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {editingObjective ? 'Update Objective' : 'Create Objective'}
                    </button>
                    {editingObjective && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingObjective(null);
                          setObjName('');
                          setObjDesc('');
                        }}
                        className="px-2.5 py-1.5 rounded border border-hairline text-xs"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                <div className="space-y-1.5 max-h-44 overflow-y-auto pt-1">
                  {loading ? (
                    <p className="text-xs text-inkMuted">Loading objectives...</p>
                  ) : objectives.length === 0 ? (
                    <p className="text-xs text-inkMuted">No objectives yet.</p>
                  ) : (
                    objectives.map((obj) => (
                      <div
                        key={obj.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border text-xs ${
                          selectedObjectiveId === obj.id
                            ? 'border-accent bg-teal-50/40'
                            : 'border-hairline bg-canvas'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedObjectiveId(obj.id);
                            loadGraph(obj.id);
                          }}
                          className="flex-1 text-left font-medium truncate"
                        >
                          {obj.task_name}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingObjective(obj);
                            setObjName(obj.task_name);
                            setObjDesc(obj.description || '');
                          }}
                          className="text-[11px] text-inkMuted hover:text-ink"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteObjective(obj.id)}
                          className="text-red-600 hover:text-red-800"
                          title="Delete objective"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Add / Edit Node */}
              {selectedObjectiveId && (
                <div className="bg-surface border border-hairline rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">
                      {editingNode ? `Edit Node: ${editingNode.title}` : 'Add PERT Node'}
                    </h2>
                    {editingNode && (
                      <button
                        type="button"
                        onClick={resetNodeForm}
                        className="text-xs text-inkMuted hover:text-ink"
                      >
                        New
                      </button>
                    )}
                  </div>
                  <form onSubmit={handleSaveNode} className="space-y-2">
                    <input
                      type="text"
                      required
                      placeholder="Node title"
                      value={nodeTitle}
                      onChange={(e) => setNodeTitle(e.target.value)}
                      className="w-full rounded-md border border-hairline bg-canvas px-2.5 py-1.5 text-xs focus:outline-none focus:border-accent"
                    />
                    <input
                      type="text"
                      placeholder="Description (optional)"
                      value={nodeDesc}
                      onChange={(e) => setNodeDesc(e.target.value)}
                      className="w-full rounded-md border border-hairline bg-canvas px-2.5 py-1.5 text-xs focus:outline-none focus:border-accent"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <label className="text-[11px] text-inkMuted">
                        Opt (O)
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          required
                          value={optTime}
                          onChange={(e) => setOptTime(e.target.value)}
                          className="mt-1 w-full rounded border border-hairline bg-canvas px-2 py-1 text-xs font-mono text-ink"
                        />
                      </label>
                      <label className="text-[11px] text-inkMuted">
                        Likely (M)
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          required
                          value={likelyTime}
                          onChange={(e) => setLikelyTime(e.target.value)}
                          className="mt-1 w-full rounded border border-hairline bg-canvas px-2 py-1 text-xs font-mono text-ink"
                        />
                      </label>
                      <label className="text-[11px] text-inkMuted">
                        Pess (P)
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          required
                          value={pessTime}
                          onChange={(e) => setPessTime(e.target.value)}
                          className="mt-1 w-full rounded border border-hairline bg-canvas px-2 py-1 text-xs font-mono text-ink"
                        />
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="flex-1 px-3 py-1.5 rounded bg-accent hover:bg-accentHover text-white text-xs font-medium"
                      >
                        {editingNode ? 'Save Node' : 'Add Node'}
                      </button>
                      {editingNode && (
                        <button
                          type="button"
                          onClick={() => handleDeleteNode(editingNode.id)}
                          className="px-3 py-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50 text-xs"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </form>
                </div>
              )}

              {/* Connect / Manage Edges */}
              {selectedObjectiveId && graph && (
                <div className="bg-surface border border-hairline rounded-lg p-4 space-y-3">
                  <h2 className="text-sm font-semibold">Dependency Edges (DAG)</h2>
                  <form onSubmit={handleCreateEdgeForm} className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        required
                        value={predId}
                        onChange={(e) => setPredId(e.target.value)}
                        className="rounded border border-hairline bg-canvas px-2 py-1.5 text-xs"
                      >
                        <option value="">Predecessor</option>
                        {graph.nodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.title}
                          </option>
                        ))}
                      </select>
                      <select
                        required
                        value={succId}
                        onChange={(e) => setSuccId(e.target.value)}
                        className="rounded border border-hairline bg-canvas px-2 py-1.5 text-xs"
                      >
                        <option value="">Successor</option>
                        {graph.nodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full px-3 py-1.5 rounded border border-hairline bg-canvas hover:bg-mutedSurface text-xs font-medium"
                    >
                      Connect Edge
                    </button>
                  </form>

                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {graph.edges.map((e) => (
                      <div
                        key={e.id}
                        className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-canvas border border-hairline text-[11px]"
                      >
                        <span className="truncate">
                          {e.predecessor_title} &rarr; {e.successor_title}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteEdge(e.id)}
                          className="text-red-600 hover:text-red-800 shrink-0"
                          title="Delete edge"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>

            {/* Right: ReactFlow Graph Canvas */}
            <section className="lg:col-span-8 bg-surface border border-hairline rounded-lg overflow-hidden flex flex-col min-h-[540px]">
              <div className="px-4 py-2.5 border-b border-hairline flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium">
                    {graph?.objective?.task_name || 'Select or create an objective'}
                  </span>
                  {connectingEdge && (
                    <span className="font-mono text-[11px] text-accent">
                      Saving edge...
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {graph && (
                    <span className="text-[11px] text-inkMuted hidden sm:inline">
                      Left-click canvas to add node &middot; Drag handle to connect nodes
                    </span>
                  )}
                  {graph && graph.critical_path.length > 0 && (
                    <span className="font-mono text-[11px] text-accent">
                      Critical Path: {graph.critical_path.map((n) => n.title).join(' -> ')}
                    </span>
                  )}
                </div>
              </div>

              <div ref={canvasWrapperRef} className="relative flex-1 min-h-[480px]">
                {graph ? (
                  <>
                    <ReactFlow
                      nodes={flowNodes}
                      edges={flowEdges}
                      nodeTypes={nodeTypes}
                      nodesConnectable
                      connectionMode={ConnectionMode.Strict}
                      onConnect={handleConnectEdge}
                      onPaneClick={handlePaneLeftClick}
                      onNodeClick={() => setPaneMenu(null)}
                      fitView
                    >
                      <Background gap={20} size={1} color="#E2DFD7" />
                      <Controls />
                      <MiniMap pannable zoomable />
                    </ReactFlow>

                    {paneMenu && (
                      <div
                        style={{ left: paneMenu.x, top: paneMenu.y }}
                        className="absolute z-30 w-64 rounded-lg border border-hairline bg-surface shadow-lg p-2.5 space-y-2 animate-pop-in origin-top-left"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-between pb-1.5 border-b border-hairline">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-inkMuted">
                            Canvas Actions
                          </span>
                          <button
                            type="button"
                            onClick={() => setPaneMenu(null)}
                            className="p-0.5 rounded text-inkMuted hover:text-ink"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {paneMenu.mode === 'menu' ? (
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setPaneMenu({ ...paneMenu, mode: 'custom' })}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium text-left"
                            >
                              <Plus className="h-3.5 w-3.5 shrink-0" />
                              <span>Create New Node...</span>
                            </button>
                            <button
                              type="button"
                              disabled={creatingFromMenu}
                              onClick={() =>
                                handleQuickCreateNode({
                                  title: `Task ${(graph.nodes.length || 0) + 1}`,
                                  optimistic_time: 1,
                                  most_likely_time: 2,
                                  pessimistic_time: 4,
                                })
                              }
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border border-hairline bg-canvas hover:bg-mutedSurface text-xs text-ink text-left"
                            >
                              <span>Quick Task Node</span>
                              <span className="font-mono text-[10px] text-inkMuted">1/2/4</span>
                            </button>
                            <button
                              type="button"
                              disabled={creatingFromMenu}
                              onClick={() =>
                                handleQuickCreateNode({
                                  title: `Milestone ${(graph.nodes.length || 0) + 1}`,
                                  optimistic_time: 0,
                                  most_likely_time: 0,
                                  pessimistic_time: 0,
                                })
                              }
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border border-hairline bg-canvas hover:bg-mutedSurface text-xs text-ink text-left"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <GitCommitHorizontal className="h-3.5 w-3.5 text-accent" />
                                Quick Milestone
                              </span>
                              <span className="font-mono text-[10px] text-inkMuted">0/0/0</span>
                            </button>
                          </div>
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleQuickCreateNode({
                                title: quickTitle.trim(),
                                description: quickDesc.trim(),
                                optimistic_time: Number(quickOpt),
                                most_likely_time: Number(quickLikely),
                                pessimistic_time: Number(quickPess),
                              });
                            }}
                            className="space-y-2"
                          >
                            <input
                              type="text"
                              required
                              autoFocus
                              placeholder="Node title"
                              value={quickTitle}
                              onChange={(e) => setQuickTitle(e.target.value)}
                              className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-xs focus:outline-none focus:border-accent"
                            />
                            <input
                              type="text"
                              placeholder="Description (optional)"
                              value={quickDesc}
                              onChange={(e) => setQuickDesc(e.target.value)}
                              className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-xs focus:outline-none focus:border-accent"
                            />
                            <div className="grid grid-cols-3 gap-1.5">
                              <label className="text-[10px] text-inkMuted">
                                O
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  required
                                  value={quickOpt}
                                  onChange={(e) => setQuickOpt(e.target.value)}
                                  className="mt-0.5 w-full rounded border border-hairline bg-canvas px-1.5 py-1 text-xs font-mono text-ink"
                                />
                              </label>
                              <label className="text-[10px] text-inkMuted">
                                M
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  required
                                  value={quickLikely}
                                  onChange={(e) => setQuickLikely(e.target.value)}
                                  className="mt-0.5 w-full rounded border border-hairline bg-canvas px-1.5 py-1 text-xs font-mono text-ink"
                                />
                              </label>
                              <label className="text-[10px] text-inkMuted">
                                P
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  required
                                  value={quickPess}
                                  onChange={(e) => setQuickPess(e.target.value)}
                                  className="mt-0.5 w-full rounded border border-hairline bg-canvas px-1.5 py-1 text-xs font-mono text-ink"
                                />
                              </label>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="submit"
                                disabled={creatingFromMenu}
                                className="flex-1 px-2.5 py-1.5 rounded bg-accent hover:bg-accentHover disabled:opacity-60 text-white text-xs font-medium"
                              >
                                {creatingFromMenu ? 'Creating...' : 'Create Node'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPaneMenu({ ...paneMenu, mode: 'menu' })}
                                className="px-2 py-1.5 rounded border border-hairline text-xs"
                              >
                                Back
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-inkMuted">
                    Create an objective and add nodes to visualize the PERT DAG.
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
