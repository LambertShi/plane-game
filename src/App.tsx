import { useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { io, Socket } from 'socket.io-client'

// ============ 类型定义 ============
type Direction = 'up' | 'down' | 'left' | 'right'
type CellResult = 'hit' | 'destroyed' | 'miss'
type GamePhase = 'lobby' | 'waiting' | 'config' | 'playing' | 'finished'

interface Position { row: number; col: number }

interface PlaneData {
  id: number
  headPos: Position
  direction: Direction
  cells: Position[]
  headCell: Position
  destroyed: boolean
}

interface ServerPlayer {
  socketId: string
  name: string
  isAdmin: boolean
  status: string
  planesConfigured: boolean
  planesRemaining: number
  totalPlanes: number
  planes?: PlaneData[]
}

interface ServerRoom {
  roomId: string
  gridSize: number
  maxPlayers: number
  phase: string
  players: ServerPlayer[]
  currentTurnSocketId: string | null
  winner: string | null
  myGuesses: Record<string, Array<{ pos: Position; result: CellResult }>>
}

// ============ 飞机形状 ============
const SHAPE_UP: Position[] = [
  { row: 0, col: 0 },
  { row: 1, col: -2 }, { row: 1, col: -1 }, { row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 2 },
  { row: 2, col: 0 },
  { row: 3, col: -1 }, { row: 3, col: 0 }, { row: 3, col: 1 },
]

function rotateShape(shape: Position[], dir: Direction): Position[] {
  return shape.map(p => {
    switch (dir) {
      case 'up':    return { row: p.row, col: p.col }
      case 'down':  return { row: -p.row, col: -p.col }
      case 'left':  return { row: p.col, col: -p.row }
      case 'right': return { row: -p.col, col: p.row }
    }
  })
}

function calcCells(head: Position, dir: Direction): Position[] {
  return rotateShape(SHAPE_UP, dir).map(d => ({
    row: head.row + d.row, col: head.col + d.col,
  }))
}

function inBounds(cells: Position[], size: number): boolean {
  return cells.every(c => c.row >= 0 && c.row < size && c.col >= 0 && c.col < size)
}

function overlaps(cellsA: Position[], cellsB: Position[]): boolean {
  return cellsA.some(a => cellsB.some(b => a.row === b.row && a.col === b.col))
}

function makePlane(id: number, head: Position, dir: Direction): PlaneData {
  const cells = calcCells(head, dir)
  return { id, headPos: head, direction: dir, cells, headCell: cells[0], destroyed: false }
}

// ============ 颜色 ============
const C = {
  bg: '#0F172A', surface: '#1E293B', border: '#334155',
  text: '#F1F5F9', muted: '#94A3B8',
  blue: '#3B82F6', purple: '#8B5CF6', green: '#10B981',
  red: '#EF4444', yellow: '#F59E0B', cyan: '#06B6D4', gray: '#475569',
}

// ============ 大厅 ============
function Lobby({ onCreateRoom, onJoinRoom }: {
  onCreateRoom: (name: string, gridSize: number, maxPlayers: number) => void
  onJoinRoom: (name: string, roomId: string) => void
}) {
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [name, setName] = useState('')
  const [gridSize, setGridSize] = useState(10)
  const [maxPlayers, setMaxPlayers] = useState(2)
  const [joinRoomId, setJoinRoomId] = useState('')

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: C.bg }}>
      <div className="w-full max-w-md p-8 rounded-2xl shadow-2xl" style={{ background: C.surface }}>
        <h1 className="text-4xl font-bold text-center mb-2" style={{ color: C.text }}>
          ✈ 多人打飞机
        </h1>
        <p className="text-center mb-6" style={{ color: C.muted }}>联网对战版 — 分享房间号给朋友一起玩</p>

        {/* 模式切换 */}
        <div className="flex gap-2 mb-6">
          <button onClick={() => setMode('create')}
            className="flex-1 py-3 rounded-lg font-bold text-white cursor-pointer transition-all"
            style={{ background: mode === 'create' ? C.blue : C.border }}>
            创建房间
          </button>
          <button onClick={() => setMode('join')}
            className="flex-1 py-3 rounded-lg font-bold text-white cursor-pointer transition-all"
            style={{ background: mode === 'join' ? C.purple : C.border }}>
            加入房间
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1" style={{ color: C.muted }}>你的昵称</label>
            <input value={name} onChange={e => setName(e.target.value)}
              placeholder="输入昵称" className="w-full px-4 py-3 rounded-lg outline-none"
              style={{ background: C.bg, color: C.text, border: `2px solid ${C.border}` }} />
          </div>

          {mode === 'join' && (
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: C.muted }}>房间号</label>
              <input value={joinRoomId} onChange={e => setJoinRoomId(e.target.value.toUpperCase())}
                placeholder="输入4位房间号" maxLength={4}
                className="w-full px-4 py-3 rounded-lg outline-none text-center text-2xl tracking-widest font-mono"
                style={{ background: C.bg, color: C.text, border: `2px solid ${C.border}` }} />
            </div>
          )}

          {mode === 'create' && (
            <>
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: C.muted }}>
                  棋盘大小: {gridSize} x {gridSize}
                </label>
                <input type="range" min={8} max={15} value={gridSize}
                  onChange={e => setGridSize(+e.target.value)} className="w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: C.muted }}>
                  玩家数量: {maxPlayers} 人
                </label>
                <input type="range" min={2} max={6} value={maxPlayers}
                  onChange={e => setMaxPlayers(+e.target.value)} className="w-full" />
              </div>
            </>
          )}

          <button onClick={() => {
            if (!name.trim()) return
            if (mode === 'create') onCreateRoom(name.trim(), gridSize, maxPlayers)
            else if (joinRoomId.length === 4) onJoinRoom(name.trim(), joinRoomId)
          }}
            className="w-full py-4 rounded-lg font-bold text-white text-lg cursor-pointer transition-all hover:opacity-90 active:scale-95"
            style={{ background: mode === 'create' ? C.blue : C.purple }}>
            {mode === 'create' ? '创建房间' : '加入房间'}
          </button>
        </div>

        <div className="mt-6 p-4 rounded-lg" style={{ background: C.bg }}>
          <h3 className="font-bold mb-2" style={{ color: C.text }}>游戏规则</h3>
          <ul className="text-sm space-y-1" style={{ color: C.muted }}>
            <li>• 创建房间后分享房间号给朋友</li>
            <li>• 每人配置3架飞机，轮流猜测对手位置</li>
            <li>• 命中机头 = 击毁整架飞机</li>
            <li>• 最后生存的玩家获胜</li>
          </ul>
        </div>
      </div>
    </div>
  )
}

// ============ 等待房间 ============
function WaitingRoom({ room, mySocketId }: { room: ServerRoom; mySocketId: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: C.bg }}>
      <div className="w-full max-w-md p-8 rounded-2xl shadow-2xl text-center" style={{ background: C.surface }}>
        <h1 className="text-3xl font-bold mb-2" style={{ color: C.text }}>等待玩家加入</h1>

        <div className="my-6 p-4 rounded-xl" style={{ background: C.bg }}>
          <p className="text-sm mb-2" style={{ color: C.muted }}>把房间号分享给朋友</p>
          <p className="text-5xl font-mono font-bold tracking-widest" style={{ color: C.yellow }}>
            {room.roomId}
          </p>
        </div>

        <div className="mb-6">
          <p className="text-sm mb-3" style={{ color: C.muted }}>
            玩家 ({room.players.length}/{room.maxPlayers})
          </p>
          <div className="space-y-2">
            {room.players.map(p => (
              <div key={p.socketId} className="p-3 rounded-lg flex items-center justify-between"
                style={{ background: C.border }}>
                <span className="font-medium" style={{ color: C.text }}>
                  {p.name} {p.isAdmin ? '👑' : ''} {p.socketId === mySocketId ? '(你)' : ''}
                </span>
                <span className="text-xs px-2 py-1 rounded-full text-white" style={{ background: C.green }}>
                  已连接
                </span>
              </div>
            ))}
            {Array.from({ length: room.maxPlayers - room.players.length }, (_, i) => (
              <div key={`empty-${i}`} className="p-3 rounded-lg flex items-center justify-center"
                style={{ background: C.border, opacity: 0.3 }}>
                <span style={{ color: C.muted }}>等待加入...</span>
              </div>
            ))}
          </div>
        </div>

        <div className="animate-pulse" style={{ color: C.muted }}>
          等待其他玩家加入...
        </div>
      </div>
    </div>
  )
}

// ============ 飞机配置 ============
function PlaneConfig({ gridSize, room, mySocketId, onSubmit }: {
  gridSize: number
  room: ServerRoom
  mySocketId: string
  onSubmit: (planes: PlaneData[]) => void
}) {
  const [planes, setPlanes] = useState<PlaneData[]>([])
  const [dir, setDir] = useState<Direction>('up')
  const [hover, setHover] = useState<Position | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const currentIdx = planes.length

  const myPlayer = room.players.find(p => p.socketId === mySocketId)
  const isReady = myPlayer?.planesConfigured || submitted

  const preview = useMemo(() => {
    if (!hover || currentIdx >= 3 || isReady) return null
    const cells = calcCells(hover, dir)
    const valid = inBounds(cells, gridSize)
    const overlap = planes.some(p => overlaps(cells, p.cells))
    return { cells, valid, overlap }
  }, [hover, dir, gridSize, planes, currentIdx, isReady])

  const place = useCallback((row: number, col: number) => {
    if (currentIdx >= 3 || isReady) return
    const cells = calcCells({ row, col }, dir)
    if (!inBounds(cells, gridSize)) return
    if (planes.some(p => overlaps(cells, p.cells))) return
    setPlanes(prev => [...prev, makePlane(prev.length, { row, col }, dir)])
  }, [dir, gridSize, planes, currentIdx, isReady])

  const handleSubmit = () => {
    if (planes.length === 3 && !submitted) {
      onSubmit(planes)
      setSubmitted(true)
    }
  }

  const cellColor = (row: number, col: number) => {
    for (const p of planes) {
      if (p.headCell.row === row && p.headCell.col === col) return C.red
      if (p.cells.some(c => c.row === row && c.col === col)) return C.blue
    }
    if (preview) {
      const isInPreview = preview.cells.some(c => c.row === row && c.col === col)
      if (isInPreview) {
        if (!preview.valid) return '#7F1D1D'
        if (preview.overlap) return '#78350F'
        return '#064E3B'
      }
    }
    return C.border
  }

  const dirs: Direction[] = ['up', 'down', 'left', 'right']
  const dirLabel: Record<Direction, string> = { up: '↑ 上', down: '↓ 下', left: '← 左', right: '→ 右' }

  return (
    <div className="min-h-screen p-4" style={{ background: C.bg }}>
      <div className="max-w-5xl mx-auto">
        <div className="text-center mb-6">
          <h1 className="text-3xl font-bold mb-1" style={{ color: C.text }}>配置飞机</h1>
          <p style={{ color: C.muted }}>
            {isReady ? '等待其他玩家配置...' : `点击棋盘放置飞机 (${planes.length}/3)`}
          </p>
          {/* 玩家状态条 */}
          <div className="flex justify-center gap-3 mt-3">
            {room.players.map(p => (
              <span key={p.socketId} className="text-xs px-3 py-1 rounded-full text-white"
                style={{ background: p.planesConfigured ? C.green : C.gray }}>
                {p.name} {p.planesConfigured ? '✓' : '...'}
              </span>
            ))}
          </div>
        </div>

        <div className="flex gap-6">
          <div className="w-56 shrink-0 space-y-4">
            <div className="p-4 rounded-xl" style={{ background: C.surface }}>
              <h3 className="font-bold mb-3" style={{ color: C.text }}>飞机状态</h3>
              {[0, 1, 2].map(i => (
                <div key={i} className="mb-2 p-3 rounded-lg" style={{
                  background: planes[i] ? C.green : i === currentIdx && !isReady ? C.blue : C.border,
                  opacity: planes[i] || (i === currentIdx && !isReady) ? 1 : 0.4,
                }}>
                  <span className="text-white font-medium text-sm">
                    飞机 {i + 1} — {planes[i] ? '已放置 ✓' : i === currentIdx && !isReady ? '待放置...' : '等待中'}
                  </span>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl" style={{ background: C.surface }}>
              <h3 className="font-bold mb-3" style={{ color: C.text }}>方向</h3>
              <div className="grid grid-cols-2 gap-2">
                {dirs.map(d => (
                  <button key={d} onClick={() => setDir(d)}
                    className="py-2 rounded-lg text-white text-sm font-medium cursor-pointer transition-all"
                    style={{ background: dir === d ? C.blue : C.border }}>
                    {dirLabel[d]}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-xl" style={{ background: C.surface }}>
              <h3 className="font-bold mb-3" style={{ color: C.text }}>飞机形状</h3>
              <div className="grid gap-0.5 mx-auto" style={{ gridTemplateColumns: 'repeat(5, 1fr)', width: 100 }}>
                {Array.from({ length: 4 }, (_, r) =>
                  Array.from({ length: 5 }, (_, c) => {
                    const isCell = SHAPE_UP.some(p => p.row === r && p.col + 2 === c)
                    const isHead = r === 0 && c === 2
                    return <div key={`${r}-${c}`} className="aspect-square rounded-sm"
                      style={{ background: isHead ? C.red : isCell ? C.blue : 'transparent' }} />
                  })
                )}
              </div>
            </div>
          </div>

          <div className="flex-1">
            <div className="inline-grid gap-1 p-3 rounded-xl" style={{
              background: C.surface,
              gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
              width: '100%',
              opacity: isReady ? 0.6 : 1,
            }}>
              {Array.from({ length: gridSize * gridSize }, (_, i) => {
                const row = Math.floor(i / gridSize)
                const col = i % gridSize
                return (
                  <div key={i}
                    onClick={() => place(row, col)}
                    onMouseEnter={() => setHover({ row, col })}
                    onMouseLeave={() => setHover(null)}
                    className="aspect-square rounded cursor-pointer transition-colors"
                    style={{ background: cellColor(row, col) }}
                  />
                )
              })}
            </div>

            {planes.length === 3 && !isReady && (
              <div className="mt-4 text-center">
                <button onClick={handleSubmit}
                  className="py-3 px-10 rounded-lg font-bold text-white text-lg cursor-pointer transition-all hover:opacity-90 active:scale-95"
                  style={{ background: C.green }}>
                  ✓ 准备完成！
                </button>
              </div>
            )}
            {isReady && (
              <div className="mt-4 text-center animate-pulse" style={{ color: C.muted }}>
                等待其他玩家配置飞机...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ============ 游戏棋盘 ============
function GameBoard({ room, mySocketId, onGuess, logs }: {
  room: ServerRoom
  mySocketId: string
  onGuess: (targetSocketId: string, pos: Position) => void
  logs: string[]
}) {
  const [targetId, setTargetId] = useState<string>('')
  const isMyTurn = room.currentTurnSocketId === mySocketId && room.phase === 'playing'
  const myGuesses = room.myGuesses || {}
  const myPlanes: PlaneData[] = room.players.find(p => p.socketId === mySocketId)?.planes || []

  // 默认选择第一个非自己非出局的玩家
  useEffect(() => {
    if (!targetId || !room.players.find(p => p.socketId === targetId && p.status !== 'eliminated')) {
      const first = room.players.find(p => p.socketId !== mySocketId && p.status !== 'eliminated')
      if (first) setTargetId(first.socketId)
    }
  }, [room.players, mySocketId, targetId])

  const guessesOnTarget = myGuesses[targetId] || []

  const cellColor = (row: number, col: number) => {
    const g = guessesOnTarget.find(g => g.pos.row === row && g.pos.col === col)
    if (g) {
      if (g.result === 'destroyed') return C.red
      if (g.result === 'hit') return C.yellow
      return C.gray
    }
    return C.border
  }

  const cellSymbol = (row: number, col: number) => {
    const g = guessesOnTarget.find(g => g.pos.row === row && g.pos.col === col)
    if (g) {
      if (g.result === 'destroyed') return '💥'
      if (g.result === 'hit') return '🔥'
      return '•'
    }
    return ''
  }

  const target = room.players.find(p => p.socketId === targetId)

  const statusColor: Record<string, string> = {
    waiting: C.gray, configuring: C.cyan, ready: C.cyan, playing: C.green, eliminated: C.red, winner: C.yellow,
  }
  const statusLabel: Record<string, string> = {
    waiting: '等待', configuring: '配置中', ready: '已准备', playing: '游戏中', eliminated: '已出局', winner: '胜利!',
  }

  return (
    <div className="min-h-screen p-4" style={{ background: C.bg }}>
      <div className="max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-4">
          <div>
            <h1 className="text-2xl font-bold" style={{ color: C.text }}>✈ 多人打飞机</h1>
            <span className="text-xs" style={{ color: C.muted }}>房间: {room.roomId}</span>
          </div>
          <div className="flex items-center gap-3">
            {isMyTurn && (
              <span className="px-3 py-1 rounded-full text-sm font-bold animate-pulse"
                style={{ background: C.green, color: 'white' }}>你的回合！</span>
            )}
            {!isMyTurn && room.phase === 'playing' && (
              <span className="px-3 py-1 rounded text-sm" style={{ background: C.surface, color: C.muted }}>
                等待 {room.players.find(p => p.socketId === room.currentTurnSocketId)?.name} 行动...
              </span>
            )}
          </div>
        </div>

        <div className="flex gap-4">
          {/* 左侧 */}
          <div className="w-52 shrink-0 space-y-2">
            <h3 className="font-bold text-sm mb-2" style={{ color: C.muted }}>玩家列表</h3>
            {room.players.map(p => (
              <div key={p.socketId}
                onClick={() => p.socketId !== mySocketId && p.status !== 'eliminated' && setTargetId(p.socketId)}
                className="p-3 rounded-lg cursor-pointer transition-all"
                style={{
                  background: C.surface,
                  borderLeft: p.socketId === room.currentTurnSocketId ? `3px solid ${C.blue}` : '3px solid transparent',
                  opacity: p.status === 'eliminated' ? 0.5 : 1,
                  outline: p.socketId === targetId ? `2px solid ${C.cyan}` : 'none',
                }}>
                <div className="flex justify-between items-center">
                  <span className="font-medium text-sm" style={{ color: C.text }}>
                    {p.name} {p.isAdmin ? '👑' : ''} {p.socketId === mySocketId ? '(我)' : ''}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full text-white"
                    style={{ background: statusColor[p.status] || C.gray }}>
                    {statusLabel[p.status] || p.status}
                  </span>
                </div>
                <div className="text-xs mt-1" style={{ color: C.muted }}>
                  飞机: {p.planesRemaining}/{p.totalPlanes}
                </div>
              </div>
            ))}

            {/* 自己的飞机缩略图 */}
            {myPlanes.length > 0 && (
              <div className="mt-4 p-3 rounded-xl" style={{ background: C.surface }}>
                <h3 className="font-bold text-sm mb-2" style={{ color: C.text }}>我的飞机</h3>
                <div className="inline-grid gap-0.5 p-1 rounded" style={{
                  gridTemplateColumns: `repeat(${room.gridSize}, 1fr)`, background: C.bg,
                }}>
                  {Array.from({ length: room.gridSize * room.gridSize }, (_, i) => {
                    const row = Math.floor(i / room.gridSize), col = i % room.gridSize
                    let bg = 'transparent'
                    for (const p of myPlanes) {
                      if (p.headCell.row === row && p.headCell.col === col) { bg = p.destroyed ? '#7F1D1D' : C.red; break }
                      if (p.cells.some(c => c.row === row && c.col === col)) { bg = p.destroyed ? '#1E3A5F' : C.blue; break }
                    }
                    return <div key={i} className="rounded-sm" style={{ background: bg, width: 6, height: 6 }} />
                  })}
                </div>
              </div>
            )}

            {/* 实时日志 */}
            <div className="mt-4 p-3 rounded-xl max-h-48 overflow-y-auto" style={{ background: C.surface }}>
              <h3 className="font-bold text-xs mb-2" style={{ color: C.text }}>战况</h3>
              {logs.slice(-10).reverse().map((log, i) => (
                <p key={i} className="text-xs mb-1" style={{ color: C.muted }}>{log}</p>
              ))}
            </div>
          </div>

          {/* 棋盘 */}
          <div className="flex-1">
            {target && (
              <>
                <div className="mb-2">
                  <h2 className="font-bold" style={{ color: C.text }}>猜测: {target.name} 的棋盘</h2>
                </div>
                <div className="inline-grid gap-1 p-3 rounded-xl" style={{
                  background: C.surface,
                  gridTemplateColumns: `repeat(${room.gridSize}, minmax(0, 1fr))`,
                  width: '100%',
                }}>
                  {Array.from({ length: room.gridSize * room.gridSize }, (_, i) => {
                    const row = Math.floor(i / room.gridSize), col = i % room.gridSize
                    const guessed = guessesOnTarget.some(g => g.pos.row === row && g.pos.col === col)
                    return (
                      <div key={i}
                        onClick={() => isMyTurn && !guessed && onGuess(targetId, { row, col })}
                        className="aspect-square rounded flex items-center justify-center text-xs transition-colors"
                        style={{
                          background: cellColor(row, col),
                          cursor: isMyTurn && !guessed ? 'pointer' : 'default',
                          opacity: guessed ? 1 : 0.5,
                        }}>
                        {cellSymbol(row, col)}
                      </div>
                    )
                  })}
                </div>
                <div className="mt-3 flex gap-4 text-xs" style={{ color: C.muted }}>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: C.red }} /> 击毁</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: C.yellow }} /> 击中</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: C.gray }} /> 未命中</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* 胜利弹窗 */}
        {room.phase === 'finished' && room.winner && (
          <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: 'rgba(0,0,0,0.7)' }}>
            <div className="p-10 rounded-2xl text-center" style={{ background: C.surface }}>
              <h2 className="text-4xl font-bold mb-4" style={{ color: C.yellow }}>🎉 游戏结束!</h2>
              <p className="text-2xl mb-6" style={{ color: C.text }}>
                {room.players.find(p => p.socketId === room.winner)?.name}
                {room.winner === mySocketId ? ' (你)' : ''} 获得胜利！
              </p>
              <button onClick={() => window.location.reload()}
                className="py-3 px-8 rounded-lg font-bold text-white text-lg cursor-pointer"
                style={{ background: C.blue }}>
                重新开始
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ============ 主应用 ============
export default function App() {
  const [phase, setPhase] = useState<GamePhase>('lobby')
  const [room, setRoom] = useState<ServerRoom | null>(null)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const socketRef = useRef<Socket | null>(null)
  const [mySocketId, setMySocketId] = useState('')

  // 连接服务器
  useEffect(() => {
    // 开发环境连 3001，生产环境前后端同一个端口（同源）
    const serverUrl = import.meta.env.DEV
      ? 'http://localhost:3001'
      : window.location.origin

    const s = io(serverUrl, { transports: ['websocket', 'polling'] })
    socketRef.current = s

    s.on('connect', () => {
      setMySocketId(s.id!)
      console.log('已连接服务器', s.id)
    })

    s.on('room_created', ({ roomId }) => {
      setPhase('waiting')
      addLog(`房间 ${roomId} 已创建`)
    })

    s.on('join_success', ({ roomId }) => {
      addLog(`成功加入房间 ${roomId}`)
    })

    s.on('room_update', (data: ServerRoom) => {
      setRoom(data)
      if (data.phase === 'waiting') setPhase('waiting')
      else if (data.phase === 'config' || data.phase === 'configuring') setPhase('config')
      else if (data.phase === 'playing') setPhase('playing')
      else if (data.phase === 'finished') setPhase('finished')
    })

    s.on('game_started', ({ message }) => {
      addLog(message)
    })

    s.on('guess_result', ({ attackerName, targetName, result }) => {
      const resultLabel = result === 'destroyed' ? '💥击毁' : result === 'hit' ? '🔥击中' : '未命中'
      addLog(`${attackerName} → ${targetName}: ${resultLabel}`)
    })

    s.on('player_eliminated', ({ name }) => {
      addLog(`⚠ ${name} 所有飞机被击毁，出局！`)
    })

    s.on('player_disconnected', ({ name }) => {
      addLog(`${name} 断开连接`)
    })

    s.on('game_over', ({ winnerName }) => {
      addLog(`🎉 ${winnerName} 获得胜利！`)
    })

    s.on('error_msg', ({ message }) => {
      setError(message)
      setTimeout(() => setError(''), 3000)
    })

    return () => { s.disconnect() }
  }, [])

  const addLog = (msg: string) => {
    setLogs(prev => [...prev, msg])
  }

  const handleCreateRoom = (name: string, gridSize: number, maxPlayers: number) => {
    socketRef.current?.emit('create_room', { name, gridSize, maxPlayers })
  }

  const handleJoinRoom = (name: string, roomId: string) => {
    socketRef.current?.emit('join_room', { roomId, name })
  }

  const handleSubmitPlanes = (planes: PlaneData[]) => {
    socketRef.current?.emit('submit_planes', {
      planes: planes.map(p => ({ headPos: p.headPos, direction: p.direction }))
    })
  }

  const handleGuess = (targetSocketId: string, pos: Position) => {
    socketRef.current?.emit('make_guess', { targetSocketId, pos })
  }

  // ---- 渲染 ----
  return (
    <>
      {/* 错误提示 */}
      {error && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-lg text-white font-bold"
          style={{ background: C.red }}>
          {error}
        </div>
      )}

      {phase === 'lobby' && (
        <Lobby onCreateRoom={handleCreateRoom} onJoinRoom={handleJoinRoom} />
      )}

      {phase === 'waiting' && room && (
        <WaitingRoom room={room} mySocketId={mySocketId} />
      )}

      {phase === 'config' && room && (
        <PlaneConfig gridSize={room.gridSize} room={room} mySocketId={mySocketId} onSubmit={handleSubmitPlanes} />
      )}

      {(phase === 'playing' || phase === 'finished') && room && (
        <GameBoard room={room} mySocketId={mySocketId} onGuess={handleGuess} logs={logs} />
      )}
    </>
  )
}
