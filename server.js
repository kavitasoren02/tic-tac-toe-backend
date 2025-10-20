import express from "express"
import { createServer } from "http"
import { Server } from "socket.io"
import cors from "cors"
import dotenv from "dotenv"
import mongoose from "mongoose"
import { GameRoom } from "./models/GameRoom.js"
import { Player } from "./models/Player.js"
import { GameLogic } from "./utils/gameLogic.js"

dotenv.config()

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, {
    cors: {
        origin: process.env.FRONTEND_URL || "http://localhost:5173",
        methods: ["GET", "POST"],
    },
})

app.use(cors())
app.use(express.json())

mongoose
    .connect(process.env.MONGODB_URI || "mongodb://localhost:27017/tictactoe")
    .then(() => console.log("MongoDB connected"))
    .catch((err) => console.log("MongoDB connection error:", err))

app.post("/api/cleanup", async (req, res) => {
    try {
        const result = await GameRoom.deleteMany({})
        await Player.deleteMany({})
        socketConnections.clear()
        roomSockets.clear()
        res.json({ message: "All rooms and players cleared", deletedRooms: result.deletedCount })
    } catch (error) {
        res.status(500).json({ error: error.message })
    }
})

app.get("/api/rooms", async (req, res) => {
    try {
        const rooms = await GameRoom.find({ status: "waiting" }).select("_id playerCount maxPlayers")
        res.json(rooms)
    } catch (error) {
        res.status(500).json({ error: error.message })
    }
})

app.post("/api/rooms", async (req, res) => {
    try {
        const room = new GameRoom()
        await room.save()
        res.json({ roomId: room._id })
    } catch (error) {
        res.status(500).json({ error: error.message })
    }
})

const socketConnections = new Map() // socketId -> { playerId, roomId, symbol }
const roomSockets = new Map() // roomId -> { socketId1: symbol, socketId2: symbol }

io.on("connection", (socket) => {
    console.log("[v0] User connected:", socket.id)

    socket.on("join-room", async (data) => {
        const { roomId, playerName } = data

        try {
            const room = await GameRoom.findById(roomId)

            if (!room) {
                socket.emit("error", { message: "Room not found" })
                return
            }

            if (room.playerCount >= room.maxPlayers) {
                socket.emit("error", { message: "Room is full" })
                return
            }

            const symbol = room.playerCount === 0 ? "X" : "O"

            const player = new Player({
                socketId: socket.id,
                name: playerName,
                roomId: roomId,
                symbol: symbol,
            })
            await player.save()

            socketConnections.set(socket.id, {
                playerId: player._id.toString(),
                roomId: roomId.toString(),
                symbol: symbol,
            })

            if (!roomSockets.has(roomId.toString())) {
                roomSockets.set(roomId.toString(), {})
            }
            roomSockets.get(roomId.toString())[socket.id] = symbol

            room.playerCount += 1
            room.players.push(player._id)

            if (room.playerCount === 2) {
                room.status = "playing"
                room.gameState = GameLogic.initializeBoard()
                const socketIds = Object.keys(roomSockets.get(roomId.toString()))
                room.currentTurn = socketIds[0]
            }

            await room.save()

            socket.join(roomId.toString())

            const socketIds = Object.keys(roomSockets.get(roomId.toString()))

            socket.emit("player-joined", {
                playerCount: room.playerCount,
                maxPlayers: room.maxPlayers,
                gameState: room.gameState,
                currentTurn: room.currentTurn,
                players: socketIds,
                yourSocketId: socket.id,
                yourSymbol: symbol,
            })

            socket.broadcast.to(roomId.toString()).emit("opponent-joined", {
                playerCount: room.playerCount,
                maxPlayers: room.maxPlayers,
                gameState: room.gameState,
                currentTurn: room.currentTurn,
                players: socketIds,
            })

            console.log("[v0] Room state:", {
                roomId: room._id,
                playerCount: room.playerCount,
                currentTurn: room.currentTurn,
                socketIds: socketIds,
            })

            const activeRooms = await GameRoom.find({ status: "waiting" }).select("_id playerCount maxPlayers")
            io.emit("rooms-updated", activeRooms)
        } catch (error) {
            console.error("[v0] Join room error:", error)
            socket.emit("error", { message: error.message })
        }
    })

    socket.on("make-move", async (data) => {
        const { roomId, position } = data

        try {
            const room = await GameRoom.findById(roomId)

            if (!room || room.status !== "playing") {
                socket.emit("error", { message: "Invalid game state" })
                return
            }

            console.log("[v0] Make move attempt:", {
                socketId: socket.id,
                currentTurn: room.currentTurn,
                isYourTurn: room.currentTurn === socket.id,
                position: position,
            })

            if (room.currentTurn !== socket.id) {
                console.log("[v0] Not your turn. Current turn:", room.currentTurn, "Your socket:", socket.id)
                socket.emit("error", { message: "Not your turn" })
                return
            }

            const roomSocketMap = roomSockets.get(roomId.toString())
            const symbol = roomSocketMap[socket.id]

            if (!symbol) {
                socket.emit("error", { message: "Player symbol not found" })
                return
            }

            const result = GameLogic.makeMove(room.gameState, position, symbol)

            if (!result.valid) {
                socket.emit("error", { message: "Invalid move" })
                return
            }

            room.gameState = result.board

            const gameResult = GameLogic.checkGameEnd(result.board)

            if (gameResult.ended) {
                room.status = "finished"
                room.winner = gameResult.winner
                await room.save()

                io.to(roomId.toString()).emit("game-ended", {
                    winner: gameResult.winner,
                    board: result.board,
                })
            } else {
                const socketIds = Object.keys(roomSocketMap)
                const currentPlayerIndex = socketIds.indexOf(socket.id)
                const nextPlayerSocketId = socketIds[currentPlayerIndex === 0 ? 1 : 0]

                room.currentTurn = nextPlayerSocketId
                await room.save()

                console.log("[v0] Move made. Next turn:", room.currentTurn)

                io.to(roomId.toString()).emit("move-made", {
                    board: result.board,
                    currentTurn: room.currentTurn,
                    position: position,
                })
            }
        } catch (error) {
            console.error("[v0] Make move error:", error)
            socket.emit("error", { message: error.message })
        }
    })

    socket.on("disconnect", async () => {
        console.log("[v0] User disconnected:", socket.id)

        try {
            const connectionInfo = socketConnections.get(socket.id)
            socketConnections.delete(socket.id)

            if (connectionInfo) {
                const { roomId, playerId } = connectionInfo
                const room = await GameRoom.findById(roomId)

                if (room) {
                    room.playerCount -= 1
                    if (room.playerCount === 0) {
                        await GameRoom.deleteOne({ _id: roomId })
                        roomSockets.delete(roomId)
                    } else {
                        room.status = "waiting"
                        room.currentTurn = null
                        room.gameState = Array(9).fill(null)
                        await room.save()
                    }

                    io.to(roomId).emit("player-left", { playerCount: room?.playerCount || 0 })

                    const activeRooms = await GameRoom.find({ status: "waiting" }).select("_id playerCount maxPlayers")
                    io.emit("rooms-updated", activeRooms)
                }

                if (playerId) {
                    await Player.deleteOne({ _id: playerId })
                }
            }
        } catch (error) {
            console.error("[v0] Disconnect error:", error)
        }
    })
})

const PORT = process.env.PORT || 3001
httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`)
})
