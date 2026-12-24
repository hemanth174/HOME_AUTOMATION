'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { setLocalDeviceState, triggerLocalAll, fetchLocalDevices, fetchMeshNodes } from '@/lib/localApi';
import { checkInternet } from '@/lib/netCheck';
import useLocalConnection from './useLocalConnection';
import { startPresenceRefresh } from '@/lib/presenceRefresh';
import { mergeLiveDevice, subscribeLive, upsertById } from '@/lib/liveSync';
import { flushActivity, recordActivity } from '@/lib/activityLogger';

const LOCAL_STORAGE_BOARDS = 'home_auto_cached_boards';
const LOCAL_STORAGE_DEVICES = 'home_auto_cached_devices';
const LOCAL_STORAGE_PRESETS = 'home_auto_cached_presets';
const LOCAL_STORAGE_OWNER = 'home_auto_cache_owner';
const INTERNET_CHECK_INTERVAL = 30000;

// Tries once more after a dropped connection. A second try is safe because it
// writes the same state. It returns the saved rows, so "nothing saved" is noticed.
async function saveDeviceState(buildQuery) {
  let result;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 400));
    try { result = await buildQuery().select('id'); } catch (error) { result = { error }; }
    if (!result.error || result.error.code) break;
  }
  if (result.error) throw result.error;
  if (!result.data?.length) throw new Error('The device was not updated');
}

export default function useDashboardData() {
  const [user, setUser] = useState(null);
  const [boards, setBoards] = useState([]);
  const [devices, setDevices] = useState([]);
  const [presets, setPresets] = useState([]);
  const [expandedBoards, setExpandedBoards] = useState({});
  const [loading, setLoading] = useState(true);
  const [isClientOnline, setIsClientOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const boardsRef = useRef([]);
  const presenceRef = useRef(null);
  const refreshLiveRef = useRef(null);
  const hasCacheRef = useRef(false);

  const { isLocalConnected, leaderNode, localUrl, checkConnection } = useLocalConnection();

  // Track REAL online/offline status.
  // navigator.onLine goes true when the phone joins the ESP32 SoftAP
  // (HOME-AUTO-LEADER) even with no internet - only a verified probe
  // may mark cloud sync as available again.
  useEffect(() => {
    let active = true;

    const evaluate = async () => {
      const up = await checkInternet();
      if (active) setIsClientOnline(up);
    };

    evaluate();
    window.addEventListener('online', evaluate);
    window.addEventListener('offline', evaluate);
    const interval = setInterval(evaluate, INTERNET_CHECK_INTERVAL);

    return () => {
      active = false;
      window.removeEventListener('online', evaluate);
      window.removeEventListener('offline', evaluate);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    boardsRef.current = boards;
  }, [boards]);

  // Load offline cache on boot
  useEffect(() => {
    try {
      const cachedBoards = localStorage.getItem(LOCAL_STORAGE_BOARDS);
      const cachedDevices = localStorage.getItem(LOCAL_STORAGE_DEVICES);
      const cachedPresets = localStorage.getItem(LOCAL_STORAGE_PRESETS);

      if (cachedBoards) {
        const parsed = JSON.parse(cachedBoards);
        setBoards(parsed);
        setExpandedBoards((previous) => {
          const next = { ...(previous || {}) };
          parsed.forEach((board) => {
            if (next[board.id] === undefined) next[board.id] = true;
          });
          return next;
        });
      }
      if (cachedDevices) setDevices(JSON.parse(cachedDevices));
      hasCacheRef.current = Boolean(cachedBoards && cachedDevices);
      if (cachedPresets) setPresets(JSON.parse(cachedPresets));
    } catch (e) {
      console.warn('Failed to load local cache', e);
    }
  }, []);

  // Auth sync
  useEffect(() => {
    let active = true;
    const checkAuth = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (active && user) {
          setUser((previous) => (previous?.id === user.id ? previous : user));
        }
      } catch (err) {
        console.warn('Auth check skipped:', err);
      }
    };
    checkAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        const nextUser = session?.user || null;
        setUser((previous) => (previous?.id === nextUser?.id ? previous : nextUser));
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Fetch cloud data when user is present
  useEffect(() => {
    let active = true;

    // Safety timeout: Always dismiss loading screen after 1.2s max if offline
    const maxLoadingTimer = setTimeout(() => {
      if (active) setLoading(false);
    }, 1200);

    if (!user) {
      setLoading(false);
      clearTimeout(maxLoadingTimer);
      return;
    }

    // Show the last known rooms straight away, but only to the account that saved them.
    try {
      const owner = localStorage.getItem(LOCAL_STORAGE_OWNER);
      if (owner && owner !== user.id) {
        [LOCAL_STORAGE_BOARDS, LOCAL_STORAGE_DEVICES, LOCAL_STORAGE_PRESETS].forEach((key) => localStorage.removeItem(key));
        setBoards([]); setDevices([]); setPresets([]);
      } else if (owner && hasCacheRef.current) {
        setLoading(false);
      }
      localStorage.setItem(LOCAL_STORAGE_OWNER, user.id);
    } catch {}

    const fetchData = async () => {
      try {
        const [boardsRes, devicesRes, presetsRes] = await Promise.all([
          supabase.from('boards').select('id, name, board_identifier, last_seen').eq('user_id', user.id).order('created_at'),
          supabase.from('devices').select('id, name, is_on, feedback_on, last_changed, relay_index, board_id').eq('user_id', user.id).order('relay_index'),
          supabase.from('presets').select('id, name, actions').eq('user_id', user.id).order('created_at'),
        ]);

        if (!active) return;
        clearTimeout(maxLoadingTimer);

        if (boardsRes.data) {
          setBoards(boardsRes.data);
          try { localStorage.setItem(LOCAL_STORAGE_BOARDS, JSON.stringify(boardsRes.data)); } catch {}
          setExpandedBoards((previous) => {
            const next = { ...(previous || {}) };
            boardsRes.data.forEach((board) => {
              if (next[board.id] === undefined) next[board.id] = true;
            });
            return next;
          });
        }

        if (devicesRes.data) {
          setDevices(devicesRes.data);
          try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(devicesRes.data)); } catch {}
        }

        if (presetsRes.data) {
          const parsedPresets = presetsRes.data.map(p => {
            let actions = p.actions;
            if (typeof actions === 'string') {
              try { actions = JSON.parse(actions); } catch(e) { actions = []; }
            }
            return { ...p, actions };
          });
          setPresets(parsedPresets);
          try { localStorage.setItem(LOCAL_STORAGE_PRESETS, JSON.stringify(parsedPresets)); } catch {}
        }
      } catch (err) {
        console.warn('Error fetching cloud data, relying on local state:', err);
      } finally {
        clearTimeout(maxLoadingTimer);
        if (active) setLoading(false);
      }
    };

    fetchData();

    return () => {
      active = false;
      clearTimeout(maxLoadingTimer);
    };
  }, [user]);

  // Realtime delivers changes. See presenceRefresh.js for how offline boards are
  // noticed without polling the database every few seconds.
  useEffect(() => {
    if (!user?.id) return undefined;
    let active = true;
    let inFlight = false;
    const refreshBoardPresence = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const [boardsResult, devicesResult] = await Promise.all([
          supabase.from('boards')
            .select('id, name, board_identifier, last_seen')
            .eq('user_id', user.id)
            .order('created_at'),
          supabase.from('devices')
            .select('id, name, is_on, feedback_on, last_changed, relay_index, board_id')
            .eq('user_id', user.id)
            .order('relay_index'),
        ]);
        if (!active) return;
        if (boardsResult.data) {
          // The navbar shows the same rows, so share them instead of refetching.
          window.dispatchEvent(new CustomEvent('vikatech-boards-refreshed', {
            detail: { userId: user.id, boards: boardsResult.data },
          }));
        }
        setBoards((current) => {
          if (!boardsResult.data) return [...current];
          const localOnly = current.filter((board) => board._localOnly &&
            !boardsResult.data.some((cloudBoard) => cloudBoard.board_identifier === board.board_identifier));
          return [...boardsResult.data, ...localOnly];
        });
        if (devicesResult.data) {
          setDevices((current) => {
            const previousById = new Map(current.map((device) => [device.id, device]));
            const updated = devicesResult.data.map((device) => {
              const previous = previousById.get(device.id);
              if (isLocalConnected && previous?._lastSource === 'local') {
                return { ...device, is_on: previous.is_on, feedback_on: previous.feedback_on,
                  _lastSource: 'local' };
              }
              if (previous?._lastSource === 'cloud' &&
                  Date.now() - (previous._optimisticAt || 0) < 5000) {
                return { ...device, is_on: previous.is_on, _lastSource: 'cloud',
                  _optimisticAt: previous._optimisticAt, _sentAt: previous._sentAt };
              }
              return device;
            });
            const cloudIds = new Set(updated.map((device) => device.id));
            updated.push(...current.filter((device) => device._localOnly && !cloudIds.has(device.id)));
            try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
            return updated;
          });
        }
      } catch {
        // The clock must still re-evaluate cached timestamps while offline.
        if (active) setBoards((current) => [...current]);
      } finally {
        inFlight = false;
      }
    };
    const presence = startPresenceRefresh({
      refresh: refreshBoardPresence,
      onTick: () => setBoards((current) => [...current]),
    });
    presenceRef.current = presence;
    refreshLiveRef.current = () => { presence.noteFetch(); return refreshBoardPresence(); };
    return () => {
      active = false;
      presence.stop();
      if (presenceRef.current === presence) presenceRef.current = null;
    };
  }, [user?.id, isLocalConnected]);

  // Realtime subscription
  useEffect(() => {
    if (!user) return;
    let presetsLoaded = false;

    const channel = supabase
      .channel('dashboard-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'devices', filter: `user_id=eq.${user.id}` }, (payload) => {
        if (payload.eventType === 'UPDATE') {
          setDevices(prev => {
            const updated = payload.new.deleted_at
              ? prev.filter(d => d.id !== payload.new.id)
              : prev.map(d => d.id === payload.new.id ? mergeLiveDevice(d, payload.new) : d);
            try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
            return updated;
          });
        } else if (payload.eventType === 'INSERT') {
          setDevices(prev => {
            const updated = upsertById(prev, payload.new);
            try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
            return updated;
          });
        } else if (payload.eventType === 'DELETE') {
          setDevices(prev => {
            const updated = prev.filter(d => d.id !== payload.old.id);
            try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
            return updated;
          });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'presets', filter: `user_id=eq.${user.id}` }, (payload) => {
        let newPreset = payload.new;
        if (newPreset && typeof newPreset.actions === 'string') {
          try { newPreset.actions = JSON.parse(newPreset.actions); } catch(e) { newPreset.actions = []; }
        }
        if (payload.eventType === 'UPDATE') setPresets(prev => newPreset.deleted_at
          ? prev.filter(p => p.id !== newPreset.id)
          : prev.map(p => p.id === newPreset.id ? newPreset : p));
        else if (payload.eventType === 'INSERT') setPresets(prev => upsertById(prev, newPreset));
        else if (payload.eventType === 'DELETE') setPresets(prev => prev.filter(p => p.id !== payload.old.id));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'boards', filter: `user_id=eq.${user.id}` }, (payload) => {
        presenceRef.current?.noteEvent();
        if (payload.eventType === 'UPDATE') setBoards(prev => payload.new.deleted_at
          ? prev.filter(b => b.id !== payload.new.id)
          : prev.map(b => b.id === payload.new.id ? payload.new : b));
        else if (payload.eventType === 'INSERT') setBoards(prev => upsertById(prev, payload.new));
        else if (payload.eventType === 'DELETE') setBoards(prev => prev.filter(b => b.id !== payload.old.id));
      });

    // Covers changes made while the page was connecting, asleep or offline.
    const resync = async () => {
      void flushActivity(supabase, user.id);
      void refreshLiveRef.current?.();
      // The page has only just loaded the presets when the channel first connects.
      if (!presetsLoaded) { presetsLoaded = true; return; }
      const { data } = await supabase.from('presets').select('id, name, actions')
        .eq('user_id', user.id).order('created_at');
      if (data) {
        setPresets(data.map((preset) => {
          let actions = preset.actions;
          if (typeof actions === 'string') {
            try { actions = JSON.parse(actions); } catch { actions = []; }
          }
          return { ...preset, actions };
        }));
      }
    };
    return subscribeLive(supabase, channel, resync);
  }, [user]);

  // When the local leader is reachable, use its aggregated mesh snapshot for
  // the dashboard display. This keeps cached cloud data from hiding changes
  // made on member boards while the internet is unavailable.
  useEffect(() => {
    if (!isLocalConnected) return;
    let active = true;

    let syncInFlight = false;
    const syncLocalDevices = async () => {
      if (syncInFlight || document.visibilityState !== 'visible') return;
      syncInFlight = true;
      try {
        const [localDevices, localNodes] = await Promise.all([
          fetchLocalDevices(2200),
          fetchMeshNodes(2200),
        ]);
        if (!active || (!localDevices.length && !localNodes.length)) return;

        const currentBoards = boardsRef.current;
        const localBoardIds = new Set(localNodes.map((node) => node.nodeId).filter(Boolean));
        localDevices.forEach((device) => {
          if (device.node_id) localBoardIds.add(device.node_id);
        });

        setBoards((current) => {
          const additions = [...localBoardIds]
            .filter((nodeId) => !current.some((board) => board.board_identifier === nodeId))
            .map((nodeId) => ({
              id: `local-${nodeId}`,
              name: nodeId,
              board_identifier: nodeId,
              _localOnly: true,
            }));
          return additions.length ? [...current, ...additions] : current;
        });

        setDevices((current) => {
          const updated = current.map((device) => {
            const board = currentBoards.find((item) => item.id === device.board_id);
            const local = localDevices.find(
              (item) =>
                item.relay_index === device.relay_index &&
                (!board?.board_identifier || item.node_id === board.board_identifier ||
                  (!item.node_id && currentBoards.length === 1)),
            );
            return local ? { ...device, is_on: local.is_on, feedback_on: local.feedback_on,
              _lastSource: 'local' } : device;
          });

          // Add locally reported devices that are not present in stale cloud
          // data, allowing a newly provisioned member to appear offline.
          for (const local of localDevices) {
            const board = currentBoards.find((item) => item.board_identifier === local.node_id);
            const exists = updated.some((device) =>
              device.relay_index === local.relay_index &&
              (!board || device.board_id === board.id),
            );
            if (!exists) {
              updated.push({
                id: local.id,
                name: `Device ${local.relay_index + 1}`,
                relay_index: local.relay_index,
                board_id: board?.id || `local-${local.node_id || 'esp32'}`,
                is_on: local.is_on,
                feedback_on: local.feedback_on,
                _lastSource: 'local',
                node_id: local.node_id,
                _localOnly: true,
              });
            }
          }
          try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
          return updated;
        });
      } catch {
        // The regular cloud/cache path remains available during a local retry.
      } finally {
        syncInFlight = false;
      }
    };

    syncLocalDevices();
    const timer = setInterval(syncLocalDevices, 15000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') syncLocalDevices();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [isLocalConnected]);

  /**
   * Dual-Plane Device Controller:
   * 1. If Local ESP32 connected -> dispatches directly to local REST endpoint immediately (sub-100ms response).
   * 2. Optimistically updates UI state.
   * 3. Syncs to Supabase in background if internet is active.
   */
  const controlDevice = useCallback(async (device, targetState, triggeredBy = 'Manual Web Dashboard') => {
    const newState = targetState !== undefined ? Boolean(targetState) : !device.is_on;
    const relayIndex = device.relay_index ?? 0;
    const sentAt = new Date().toISOString();

    // 1. Optimistic UI update
    setDevices(prev => {
      const updated = prev.map(d => d.id === device.id ? { ...d, is_on: newState,
        _lastSource: isLocalConnected ? 'local' : 'cloud', _optimisticAt: Date.now(), _sentAt: sentAt } : d);
      try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
      return updated;
    });

    let localDispatched = false;

    // 2. Try Local REST API if connected to ESP32 SoftAP/LAN.
    //    Multi-board: route via the owning board's identifier (node_id)
    //    so the leader proxies the command to the right room board.
    if (isLocalConnected) {
      try {
        const owningBoard = boards.find(b => b.id === device.board_id);
        const nodeId = owningBoard?.board_identifier || device.node_id || null;
        await setLocalDeviceState(relayIndex, newState, nodeId);
        localDispatched = true;
      } catch (err) {
        console.warn('Local REST dispatch failed, falling back to cloud:', err);
      }
    }

    // 3. Sync to Supabase if internet / session is available
    let cloudSynced = false;
    // isClientOnline is checked every 30 seconds, so ask again before giving up.
    if (user && (isClientOnline || await checkInternet())) {
      try {
        await saveDeviceState(() => supabase
          .from('devices')
          .update({ is_on: newState, last_changed: sentAt })
          .eq('id', device.id));
        cloudSynced = true;

        const activityLog = {
          user_id: user.id,
          device_id: device.id,
          device_name: device.name,
          action: newState ? 'turned ON' : 'turned OFF',
          triggered_by: localDispatched ? `${triggeredBy} (via ESP32 Local Mesh)` : triggeredBy
        };
        // Saved in the background, so the switch responds without waiting for it.
        const created = { ...activityLog, created_at: new Date().toISOString() };
        void recordActivity(supabase, created);
        window.dispatchEvent(new CustomEvent('dashboard-activity-created', { detail: created }));
      } catch (err) {
        console.warn('Supabase sync background error:', err);
      }
    }

    if (!localDispatched && !cloudSynced) {
      setDevices(prev => {
        const restored = prev.map(d => d.id === device.id ? { ...d, is_on: device.is_on } : d);
        try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(restored)); } catch {}
        return restored;
      });
    }
    return { success: localDispatched || cloudSynced, localDispatched, cloudSynced, newState };
  }, [isLocalConnected, user, isClientOnline, boards]);

  /**
   * Dual-Plane Bulk Switch (All ON / All OFF)
   */
  const controlAll = useCallback(async (action, triggeredBy = 'Global') => {
    const targetState = action === 'on';
    const sentAt = new Date().toISOString();

    // 1. Optimistic UI update
    setDevices(prev => {
      const updated = prev.map(d => ({ ...d, is_on: targetState, _lastSource: isLocalConnected ? 'local' : 'cloud', _optimisticAt: Date.now(), _sentAt: sentAt }));
      try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(updated)); } catch {}
      return updated;
    });

    let localDispatched = false;

    // 2. Local REST trigger
    if (isLocalConnected) {
      try {
        await triggerLocalAll(action);
        localDispatched = true;
      } catch (err) {
        console.warn('Local trigger all failed:', err);
      }
    }

    // 3. Cloud update
    let cloudSynced = false;
    // isClientOnline is checked every 30 seconds, so ask again before giving up.
    if (user && (isClientOnline || await checkInternet())) {
      try {
        // One request for every device. The database still notifies each relay.
        const cloudIds = devices.filter(d => !d._localOnly).map(d => d.id);
        if (cloudIds.length) {
          await saveDeviceState(() => supabase.from('devices')
            .update({ is_on: targetState, last_changed: sentAt })
            .eq('user_id', user.id)
            .in('id', cloudIds));
        }
        cloudSynced = true;

        const activityLog = {
          user_id: user.id,
          device_id: null,
          device_name: 'All Devices',
          action: targetState ? 'turned ON' : 'turned OFF',
          triggered_by: localDispatched ? `${triggeredBy} All (via ESP32 Local Mesh)` : `${triggeredBy} All`
        };
        // Saved in the background, so the switch responds without waiting for it.
        const created = { ...activityLog, created_at: new Date().toISOString() };
        void recordActivity(supabase, created);
        window.dispatchEvent(new CustomEvent('dashboard-activity-created', { detail: created }));
      } catch (err) {
        console.warn('Supabase global sync error:', err);
      }
    }
    if (!localDispatched && !cloudSynced) {
      setDevices(prev => {
        const restored = prev.map(d => {
          const original = devices.find(source => source.id === d.id);
          return original ? { ...d, is_on: original.is_on } : d;
        });
        try { localStorage.setItem(LOCAL_STORAGE_DEVICES, JSON.stringify(restored)); } catch {}
        return restored;
      });
    }
    return { success: localDispatched || cloudSynced, localDispatched, cloudSynced, newState: targetState };
  }, [isLocalConnected, user, isClientOnline, devices]);

  return {
    user,
    setUser,
    boards,
    setBoards,
    devices,
    setDevices,
    presets,
    setPresets,
    expandedBoards,
    setExpandedBoards,
    loading,
    setLoading,
    isClientOnline,
    isLocalConnected,
    leaderNode,
    localUrl,
    checkLocalConnection: checkConnection,
    controlDevice,
    controlAll
  };
}
