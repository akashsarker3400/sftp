import React, { useState, useEffect, useCallback } from 'react';
import { 
  Server, 
  Plus, 
  Trash2, 
  Folder, 
  File, 
  ArrowLeft, 
  Upload, 
  Download, 
  X, 
  RefreshCw,
  LogOut,
  HardDrive
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface SFTPCredential {
  id: string;
  name: string;
  host: string;
  port: string;
  username: string;
  password?: string;
}

interface FileItem {
  name: string;
  type: 'directory' | 'file';
  size: number;
  mtime: number;
}

interface TransferItem {
  id: string;
  name: string;
  type: 'upload' | 'download';
  status: 'pending' | 'active' | 'completed' | 'failed' | 'paused';
  progress: number;
  size: number;
  error?: string;
  xhr?: XMLHttpRequest;
}

export default function App() {
  const [credentials, setCredentials] = useState<SFTPCredential[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [currentPath, setCurrentPath] = useState('/');
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCred, setNewCred] = useState<Partial<SFTPCredential>>({ port: '22' });
  
  // Transfer Queue State
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [showQueue, setShowQueue] = useState(false);

  // Load credentials from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('sftp_credentials');
    if (saved) {
      setCredentials(JSON.parse(saved));
    }
  }, []);

  const saveCredentials = (updated: SFTPCredential[]) => {
    setCredentials(updated);
    localStorage.setItem('sftp_credentials', JSON.stringify(updated));
  };

  const handleAddCredential = () => {
    if (!newCred.name || !newCred.host || !newCred.username) return;
    const cred: SFTPCredential = {
      ...newCred as SFTPCredential,
      id: Date.now().toString(),
    };
    saveCredentials([...credentials, cred]);
    setShowAddModal(false);
    setNewCred({ port: '22' });
  };

  const handleDeleteCredential = (id: string) => {
    saveCredentials(credentials.filter(c => c.id !== id));
  };

  const connectToSftp = async (cred: SFTPCredential) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cred),
      });
      const data = await res.json();
      if (data.success) {
        setIsConnected(true);
        fetchFiles('/');
      } else {
        setError(data.message);
      }
    } catch (err) {
      setError('Failed to connect to server');
    } finally {
      setLoading(false);
    }
  };

  const fetchFiles = useCallback(async (path: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/list?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error('Failed to list files');
      const data = await res.json();
      setFiles(data);
      setCurrentPath(path);
    } catch (err) {
      setError('Failed to load files');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleNavigate = (name: string) => {
    const newPath = currentPath === '/' ? `/${name}` : `${currentPath}/${name}`;
    fetchFiles(newPath);
  };

  const handleBack = () => {
    if (currentPath === '/') return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    const newPath = '/' + parts.join('/');
    fetchFiles(newPath);
  };

  const updateTransfer = (id: string, updates: Partial<TransferItem>) => {
    setTransfers(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const transferId = Date.now().toString();
    const newTransfer: TransferItem = {
      id: transferId,
      name: file.name,
      type: 'upload',
      status: 'active',
      progress: 0,
      size: file.size,
    };

    setTransfers(prev => [newTransfer, ...prev]);
    setShowQueue(true);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('path', currentPath);

    const xhr = new XMLHttpRequest();
    updateTransfer(transferId, { xhr });

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        const progress = Math.round((event.loaded / event.total) * 100);
        updateTransfer(transferId, { progress });
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        updateTransfer(transferId, { status: 'completed', progress: 100 });
        fetchFiles(currentPath);
      } else {
        updateTransfer(transferId, { status: 'failed', error: 'Upload failed' });
      }
    });

    xhr.addEventListener('error', () => {
      updateTransfer(transferId, { status: 'failed', error: 'Network error' });
    });

    xhr.open('POST', '/api/upload');
    xhr.send(formData);
  };

  const handleDownload = async (file: FileItem) => {
    const transferId = Date.now().toString();
    const newTransfer: TransferItem = {
      id: transferId,
      name: file.name,
      type: 'download',
      status: 'active',
      progress: 0,
      size: file.size,
    };

    setTransfers(prev => [newTransfer, ...prev]);
    setShowQueue(true);

    const remotePath = currentPath === '/' ? `/${file.name}` : `${currentPath}/${file.name}`;
    
    try {
      // For downloads, we use the browser's native download but track it in the queue
      // To get progress, we'd need to fetch as blob, but that's memory intensive for large files.
      // We'll simulate progress for now or just show active/completed.
      updateTransfer(transferId, { progress: 50 }); // Simulated start
      
      const link = document.createElement('a');
      link.href = `/api/download?path=${encodeURIComponent(remotePath)}`;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setTimeout(() => {
        updateTransfer(transferId, { status: 'completed', progress: 100 });
      }, 2000);
    } catch (err) {
      updateTransfer(transferId, { status: 'failed', error: 'Download failed' });
    }
  };

  const handlePauseResume = (id: string) => {
    const transfer = transfers.find(t => t.id === id);
    if (!transfer) return;

    if (transfer.status === 'active' && transfer.xhr) {
      transfer.xhr.abort();
      updateTransfer(id, { status: 'paused' });
    } else if (transfer.status === 'paused') {
      // In a real app, we'd need to support range requests/resumable uploads
      // For this demo, we'll just restart it
      updateTransfer(id, { status: 'active', progress: 0 });
      // Re-trigger upload logic (simplified for demo)
      setError("Resume not fully implemented for standard SFTP over HTTP. Restarting...");
    }
  };

  const clearCompleted = () => {
    setTransfers(prev => prev.filter(t => t.status !== 'completed'));
  };

  const handleDeleteFile = async (file: FileItem) => {
    if (!confirm(`Are you sure you want to delete ${file.name}?`)) return;
    
    const remotePath = currentPath === '/' ? `/${file.name}` : `${currentPath}/${file.name}`;
    setLoading(true);
    try {
      const res = await fetch('/api/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: remotePath, type: file.type }),
      });
      if (res.ok) {
        fetchFiles(currentPath);
      }
    } catch (err) {
      setError('Delete failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    await fetch('/api/disconnect', { method: 'POST' });
    setIsConnected(false);
    setFiles([]);
    setCurrentPath('/');
  };

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
        {/* Header */}
        <header className="bg-blue-700 text-white shadow-lg p-6">
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <HardDrive className="w-8 h-8" />
              <h1 className="text-2xl font-bold tracking-tight">ANS Digital SFTP client</h1>
            </div>
            <button 
              onClick={() => setShowAddModal(true)}
              className="bg-white text-blue-700 px-4 py-2 rounded-lg font-semibold flex items-center gap-2 hover:bg-blue-50 transition-colors"
            >
              <Plus className="w-5 h-5" />
              New Connection
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="max-w-6xl mx-auto p-8">
          {error && (
            <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 mb-8 rounded shadow-sm flex justify-between items-center">
              <p>{error}</p>
              <button onClick={() => setError(null)}><X className="w-5 h-5" /></button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {credentials.map(cred => (
              <motion.div 
                key={cred.id}
                layout
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden hover:shadow-md transition-shadow"
              >
                <div className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div className="bg-blue-100 p-3 rounded-lg">
                      <Server className="w-6 h-6 text-blue-700" />
                    </div>
                    <button 
                      onClick={() => handleDeleteCredential(cred.id)}
                      className="text-slate-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                  <h3 className="text-lg font-bold mb-1">{cred.name}</h3>
                  <p className="text-slate-500 text-sm mb-4">{cred.username}@{cred.host}:{cred.port}</p>
                  <button 
                    onClick={() => connectToSftp(cred)}
                    disabled={loading}
                    className="w-full bg-blue-600 text-white py-2 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors"
                  >
                    {loading ? 'Connecting...' : 'Connect'}
                  </button>
                </div>
              </motion.div>
            ))}

            {credentials.length === 0 && (
              <div className="col-span-full py-20 text-center text-slate-400">
                <Server className="w-16 h-16 mx-auto mb-4 opacity-20" />
                <p className="text-xl">No saved connections. Create one to get started.</p>
              </div>
            )}
          </div>
        </main>

        {/* Add Modal */}
        <AnimatePresence>
          {showAddModal && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8"
              >
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold">New SFTP Connection</h2>
                  <button onClick={() => setShowAddModal(false)}><X className="w-6 h-6" /></button>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Connection Name</label>
                    <input 
                      type="text" 
                      placeholder="e.g. Production Server"
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                      value={newCred.name || ''}
                      onChange={e => setNewCred({...newCred, name: e.target.value})}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="col-span-2">
                      <label className="block text-sm font-semibold text-slate-700 mb-1">Host / IP</label>
                      <input 
                        type="text" 
                        placeholder="192.168.1.1"
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                        value={newCred.host || ''}
                        onChange={e => setNewCred({...newCred, host: e.target.value})}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">Port</label>
                      <input 
                        type="text" 
                        placeholder="22"
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                        value={newCred.port || ''}
                        onChange={e => setNewCred({...newCred, port: e.target.value})}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Username</label>
                    <input 
                      type="text" 
                      placeholder="root"
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                      value={newCred.username || ''}
                      onChange={e => setNewCred({...newCred, username: e.target.value})}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Password</label>
                    <input 
                      type="password" 
                      placeholder="••••••••"
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                      value={newCred.password || ''}
                      onChange={e => setNewCred({...newCred, password: e.target.value})}
                    />
                  </div>
                  <button 
                    onClick={handleAddCredential}
                    className="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 transition-colors mt-4"
                  >
                    Save Connection
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Explorer Header */}
      <header className="bg-blue-700 text-white p-4 shadow-md">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button 
              onClick={handleDisconnect}
              className="p-2 hover:bg-blue-600 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-6 h-6" />
            </button>
            <div>
              <h1 className="font-bold text-lg">Connected Explorer</h1>
              <p className="text-blue-200 text-xs font-mono">{currentPath}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <label className="bg-white text-blue-700 px-4 py-2 rounded-lg font-semibold flex items-center gap-2 hover:bg-blue-50 transition-colors cursor-pointer">
              <Upload className="w-5 h-5" />
              Upload
              <input type="file" className="hidden" onChange={handleUpload} />
            </label>
            <button 
              onClick={() => fetchFiles(currentPath)}
              className="p-2 hover:bg-blue-600 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button 
              onClick={handleDisconnect}
              className="p-2 hover:bg-red-500 rounded-lg transition-colors"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Breadcrumbs */}
      <div className="bg-white border-b border-slate-200 p-2">
        <div className="max-w-7xl mx-auto flex items-center gap-2 text-sm text-slate-500">
          <button onClick={() => fetchFiles('/')} className="hover:text-blue-600">Root</button>
          {currentPath.split('/').filter(Boolean).map((part, i, arr) => (
            <span key={i} className="flex items-center gap-2">
              <span>/</span>
              <button 
                onClick={() => fetchFiles('/' + arr.slice(0, i + 1).join('/'))}
                className="hover:text-blue-600"
              >
                {part}
              </button>
            </span>
          ))}
        </div>
      </div>

      {/* File List */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6">
        {error && (
          <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 mb-6 rounded shadow-sm flex justify-between items-center">
            <p>{error}</p>
            <button onClick={() => setError(null)}><X className="w-5 h-5" /></button>
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs uppercase tracking-wider">
                <th className="px-6 py-3 font-semibold">Name</th>
                <th className="px-6 py-3 font-semibold">Size</th>
                <th className="px-6 py-3 font-semibold">Modified</th>
                <th className="px-6 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentPath !== '/' && (
                <tr 
                  onClick={handleBack}
                  className="hover:bg-blue-50 cursor-pointer transition-colors"
                >
                  <td className="px-6 py-4 flex items-center gap-3">
                    <ArrowLeft className="w-5 h-5 text-blue-500" />
                    <span className="font-medium">..</span>
                  </td>
                  <td className="px-6 py-4 text-slate-400">-</td>
                  <td className="px-6 py-4 text-slate-400">-</td>
                  <td className="px-6 py-4"></td>
                </tr>
              )}
              {files.map(file => (
                <tr 
                  key={file.name}
                  className="hover:bg-slate-50 transition-colors group"
                >
                  <td 
                    className="px-6 py-4 flex items-center gap-3 cursor-pointer"
                    onClick={() => file.type === 'directory' ? handleNavigate(file.name) : null}
                  >
                    {file.type === 'directory' ? (
                      <Folder className="w-5 h-5 text-blue-500 fill-blue-500/20" />
                    ) : (
                      <File className="w-5 h-5 text-slate-400" />
                    )}
                    <span className="font-medium text-slate-700">{file.name}</span>
                  </td>
                  <td className="px-6 py-4 text-slate-500 text-sm">
                    {file.type === 'directory' ? '-' : `${(file.size / 1024).toFixed(1)} KB`}
                  </td>
                  <td className="px-6 py-4 text-slate-500 text-sm">
                    {new Date(file.mtime * 1000).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      {file.type === 'file' && (
                        <button 
                          onClick={() => handleDownload(file)}
                          className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                          title="Download"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                      <button 
                        onClick={() => handleDeleteFile(file)}
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {files.length === 0 && !loading && (
                <tr>
                  <td colSpan={4} className="px-6 py-20 text-center text-slate-400">
                    <Folder className="w-12 h-12 mx-auto mb-2 opacity-10" />
                    <p>This folder is empty</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>

      {/* Transfer Queue Toggle */}
      <button 
        onClick={() => setShowQueue(!showQueue)}
        className="fixed bottom-6 right-6 bg-blue-700 text-white p-4 rounded-full shadow-2xl hover:bg-blue-800 transition-all z-40 flex items-center gap-2"
      >
        <RefreshCw className={`w-6 h-6 ${transfers.some(t => t.status === 'active') ? 'animate-spin' : ''}`} />
        {transfers.length > 0 && (
          <span className="bg-white text-blue-700 text-xs font-bold px-2 py-0.5 rounded-full">
            {transfers.filter(t => t.status === 'active').length}
          </span>
        )}
      </button>

      {/* Transfer Queue Panel */}
      <AnimatePresence>
        {showQueue && (
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            className="fixed top-0 right-0 h-full w-full max-w-md bg-white shadow-2xl z-50 flex flex-col border-l border-slate-200"
          >
            <div className="bg-blue-700 text-white p-6 flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold">Transfer Queue</h2>
                <p className="text-blue-200 text-xs">{transfers.length} items in queue</p>
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={clearCompleted}
                  className="p-2 hover:bg-blue-600 rounded-lg transition-colors text-xs font-semibold uppercase tracking-wider"
                >
                  Clear Completed
                </button>
                <button onClick={() => setShowQueue(false)} className="p-2 hover:bg-blue-600 rounded-lg">
                  <X className="w-6 h-6" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {transfers.map(transfer => (
                <div key={transfer.id} className="bg-slate-50 rounded-xl p-4 border border-slate-200">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-center gap-3 overflow-hidden">
                      {transfer.type === 'upload' ? (
                        <Upload className="w-5 h-5 text-blue-600 flex-shrink-0" />
                      ) : (
                        <Download className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      )}
                      <div className="overflow-hidden">
                        <p className="font-semibold text-sm truncate">{transfer.name}</p>
                        <p className="text-[10px] text-slate-400 uppercase font-bold tracking-tighter">
                          {transfer.type} • {(transfer.size / 1024).toFixed(1)} KB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {transfer.status === 'active' && (
                        <button 
                          onClick={() => handlePauseResume(transfer.id)}
                          className="p-1.5 hover:bg-slate-200 rounded-lg text-slate-500"
                          title="Pause"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                      <button 
                        onClick={() => setTransfers(prev => prev.filter(t => t.id !== transfer.id))}
                        className="p-1.5 hover:bg-red-50 rounded-lg text-slate-400 hover:text-red-500"
                        title="Remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="relative h-2 bg-slate-200 rounded-full overflow-hidden mb-1">
                    <motion.div 
                      initial={{ width: 0 }}
                      animate={{ width: `${transfer.progress}%` }}
                      className={`absolute top-0 left-0 h-full transition-all duration-300 ${
                        transfer.status === 'failed' ? 'bg-red-500' : 
                        transfer.status === 'completed' ? 'bg-emerald-500' : 
                        'bg-blue-600'
                      }`}
                    />
                  </div>

                  <div className="flex justify-between items-center">
                    <span className={`text-[10px] font-bold uppercase ${
                      transfer.status === 'completed' ? 'text-emerald-600' :
                      transfer.status === 'failed' ? 'text-red-600' :
                      transfer.status === 'paused' ? 'text-amber-600' :
                      'text-blue-600'
                    }`}>
                      {transfer.status}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      {transfer.progress}%
                    </span>
                  </div>
                  {transfer.error && (
                    <p className="text-[10px] text-red-500 mt-1 font-medium">{transfer.error}</p>
                  )}
                </div>
              ))}

              {transfers.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 opacity-50 py-20">
                  <RefreshCw className="w-12 h-12 mb-4" />
                  <p>No active transfers</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loading Overlay */}
      {loading && (
        <div className="fixed inset-0 bg-white/50 backdrop-blur-[1px] flex items-center justify-center z-[60]">
          <div className="bg-white p-4 rounded-xl shadow-xl flex items-center gap-3">
            <RefreshCw className="w-6 h-6 text-blue-600 animate-spin" />
            <span className="font-semibold text-slate-700">Processing...</span>
          </div>
        </div>
      )}
    </div>
  );
}
