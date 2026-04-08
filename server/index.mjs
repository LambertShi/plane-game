import { createServer } from 'http'
import { Server } from 'socket.io'
import express from 'express'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { existsSync } from 'fs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const app = express()
const server = createServer(app)
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
})

// 生产环境：提供构建后的前端静态文件
const distPath = join(__dirname, '..', 'dist')
const indexPath = join(distPath, 'index.html')

if (existsSync(distPath)) {
  process.stdout.write('[OK] Serving static files from ' + distPath + '\n')
  app.use(express.static(distPath))
  // SPA fallback
  app.use((req, res, next) => {
    if (req.url.startsWith('/socket.io')) return next()
    if (existsSync(indexPath)) {
      res.sendFile(indexPath)
    } else {
      res.status(404).send('index.html not found in dist/')
    }
  })
} else {
  process.stdout.write('[WARN] dist/ not found at ' + distPath + '\n')
  app.use((req, res, next) => {
    if (req.url.startsWith('/socket.io')) return next()
    res.status(503).send('Frontend not built yet. Run: npm run build')
  })
}

// ========== 飞机形状 ==========
const SHAPE_UP = [
  { row: 0, col: 0 },
  { row: 1, col: -2 }, { row: 1, col: -1 }, { row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 2 },
  { row: 2, col: 0 },
  { row: 3, col: -1 }, { row: 3, col: 0 }, { row: 3, col: 1 },
]

function rotateShape(shape, dir) {
  return shape.map(p => {
    switch (dir) {
      case 'up':    return { row: p.row, col: p.col }
      case 'down':  return { row: -p.row, col: -p.col }
      case 'left':  return { row: p.col, col: -p.row }
      case 'right': return { row: -p.col, col: p.row }
    }
  })
}

function calcCells(head, dir) {
  return rotateShape(SHAPE_UP, dir).map(d => ({
    row: head.row + d.row, col: head.col + d.col,
  }))
}

// ========== 房间管理 ==========
const rooms = new Map()

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let id = ''
  for (let i = 0; i < 4; i++) id += chars[Math.floor(Math.random() * chars.length)]
  return id
}

function createRoom(adminSocketId, adminName, gridSize, maxPlayers) {
  let roomId
  do { roomId = generateRoomId() } while (rooms.has(roomId))
  const room = {
    roomId, gridSize, maxPlayers, phase: 'waiting',
    players: [{ socketId: adminSocketId, name: adminName, isAdmin: true, status: 'waiting', planes: [], guessResults: {} }],
    turnOrder: [], currentTurnIdx: 0, winner: null,
  }
  rooms.set(roomId, room)
  return room
}

function getPublicRoom(room, forSocketId) {
  return {
    roomId: room.roomId, gridSize: room.gridSize, maxPlayers: room.maxPlayers, phase: room.phase,
    players: room.players.map(p => ({
      socketId: p.socketId, name: p.name, isAdmin: p.isAdmin, status: p.status,
      planesConfigured: p.planes.length === 3,
      planesRemaining: p.planes.filter(pl => !pl.destroyed).length, totalPlanes: 3,
      planes: p.socketId === forSocketId ? p.planes : undefined,
    })),
    currentTurnSocketId: room.turnOrder[room.currentTurnIdx] || null,
    winner: room.winner,
    myGuesses: room.players.find(p => p.socketId === forSocketId)?.guessResults || {},
  }
}

function broadcastRoom(room) {
  for (const p of room.players) {
    io.to(p.socketId).emit('room_update', getPublicRoom(room, p.socketId))
  }
}

// ========== Socket.io ==========
io.on('connection', (socket) => {
  let currentRoomId = null

  socket.on('create_room', ({ name, gridSize, maxPlayers }) => {
    const room = createRoom(socket.id, name, gridSize, maxPlayers)
    currentRoomId = room.roomId
    socket.join(room.roomId)
    socket.emit('room_created', { roomId: room.roomId })
    broadcastRoom(room)
  })

  socket.on('join_room', ({ roomId, name }) => {
    const room = rooms.get(roomId)
    if (!room) return socket.emit('error_msg', { message: 'Room not found' })
    if (room.phase !== 'waiting') return socket.emit('error_msg', { message: 'Game already started' })
    if (room.players.length >= room.maxPlayers) return socket.emit('error_msg', { message: 'Room full' })
    if (room.players.some(p => p.name === name)) return socket.emit('error_msg', { message: 'Name taken' })

    room.players.push({ socketId: socket.id, name, isAdmin: false, status: 'waiting', planes: [], guessResults: {} })
    currentRoomId = roomId
    socket.join(roomId)
    socket.emit('join_success', { roomId })
    broadcastRoom(room)

    if (room.players.length === room.maxPlayers) {
      room.phase = 'config'
      room.players.forEach(p => p.status = 'configuring')
      broadcastRoom(room)
    }
  })

  socket.on('submit_planes', ({ planes }) => {
    const room = rooms.get(currentRoomId)
    if (!room || room.phase !== 'config') return
    const player = room.players.find(p => p.socketId === socket.id)
    if (!player || !Array.isArray(planes) || planes.length !== 3) return

    player.planes = planes.map((p, i) => {
      const cells = calcCells(p.headPos, p.direction)
      return { id: i, headPos: p.headPos, direction: p.direction, cells, headCell: cells[0], destroyed: false }
    })
    player.status = 'ready'
    broadcastRoom(room)

    if (room.players.every(p => p.planes.length === 3)) {
      room.phase = 'playing'
      room.turnOrder = room.players.map(p => p.socketId)
      room.currentTurnIdx = 0
      room.players.forEach(p => p.status = 'playing')
      broadcastRoom(room)
      io.to(currentRoomId).emit('game_started', { message: 'Game started!', firstTurn: room.turnOrder[0] })
    }
  })

  socket.on('make_guess', ({ targetSocketId, pos }) => {
    const room = rooms.get(currentRoomId)
    if (!room || room.phase !== 'playing') return
    if (socket.id !== room.turnOrder[room.currentTurnIdx]) return socket.emit('error_msg', { message: 'Not your turn' })

    const attacker = room.players.find(p => p.socketId === socket.id)
    const target = room.players.find(p => p.socketId === targetSocketId)
    if (!attacker || !target || target.status === 'eliminated') return

    if (!attacker.guessResults[targetSocketId]) attacker.guessResults[targetSocketId] = []
    if (attacker.guessResults[targetSocketId].some(g => g.pos.row === pos.row && g.pos.col === pos.col)) {
      return socket.emit('error_msg', { message: 'Already guessed' })
    }

    let result = 'miss'
    for (const plane of target.planes) {
      if (plane.destroyed) continue
      if (plane.headCell.row === pos.row && plane.headCell.col === pos.col) { result = 'destroyed'; plane.destroyed = true; break }
      if (plane.cells.some(c => c.row === pos.row && c.col === pos.col)) { result = 'hit'; break }
    }

    attacker.guessResults[targetSocketId].push({ pos, result })
    io.to(currentRoomId).emit('guess_result', { attackerSocketId: socket.id, attackerName: attacker.name, targetSocketId, targetName: target.name, pos, result })

    if (target.planes.every(p => p.destroyed)) {
      target.status = 'eliminated'
      io.to(currentRoomId).emit('player_eliminated', { socketId: targetSocketId, name: target.name })
    }

    const alive = room.players.filter(p => p.status !== 'eliminated')
    if (alive.length === 1) {
      alive[0].status = 'winner'
      room.phase = 'finished'
      room.winner = alive[0].socketId
      broadcastRoom(room)
      io.to(currentRoomId).emit('game_over', { winnerSocketId: alive[0].socketId, winnerName: alive[0].name })
      return
    }

    let nextIdx = room.currentTurnIdx
    do { nextIdx = (nextIdx + 1) % room.turnOrder.length } while (room.players.find(p => p.socketId === room.turnOrder[nextIdx])?.status === 'eliminated')
    room.currentTurnIdx = nextIdx
    broadcastRoom(room)
  })

  socket.on('disconnect', () => {
    if (!currentRoomId) return
    const room = rooms.get(currentRoomId)
    if (!room) return
    const player = room.players.find(p => p.socketId === socket.id)
    if (!player) return

    player.status = 'eliminated'
    io.to(currentRoomId).emit('player_disconnected', { socketId: socket.id, name: player.name })

    const alive = room.players.filter(p => p.status !== 'eliminated')
    if (alive.length <= 1 && room.phase === 'playing') {
      if (alive.length === 1) { alive[0].status = 'winner'; room.winner = alive[0].socketId }
      room.phase = 'finished'
      broadcastRoom(room)
      if (alive.length === 1) io.to(currentRoomId).emit('game_over', { winnerSocketId: alive[0].socketId, winnerName: alive[0].name })
    } else if (room.phase === 'playing') {
      if (room.turnOrder[room.currentTurnIdx] === socket.id) {
        let nextIdx = room.currentTurnIdx
        do { nextIdx = (nextIdx + 1) % room.turnOrder.length } while (room.players.find(p => p.socketId === room.turnOrder[nextIdx])?.status === 'eliminated')
        room.currentTurnIdx = nextIdx
      }
      broadcastRoom(room)
    }

    if (alive.length === 0) { rooms.delete(currentRoomId) }
  })
})

const PORT = process.env.PORT || 3001
server.listen(PORT, '0.0.0.0', () => {
  // Use process.stdout.write to avoid encoding issues on Windows
  process.stdout.write('[OK] Game server running on http://localhost:' + PORT + '\n')
})
