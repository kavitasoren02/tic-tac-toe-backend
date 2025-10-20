import mongoose from "mongoose"

const gameRoomSchema = new mongoose.Schema({
    status: {
        type: String,
        enum: ["waiting", "playing", "finished"],
        default: "waiting",
    },
    playerCount: {
        type: Number,
        default: 0,
    },
    maxPlayers: {
        type: Number,
        default: 2,
    },
    players: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Player",
        },
    ],
    gameState: {
        type: Array,
        default: Array(9).fill(null),
    },
    currentTurn: {
        type: String,
        default: null,
    },
    socketToPlayer: {
        type: Map,
        of: mongoose.Schema.Types.ObjectId,
        default: new Map(),
    },
    playerSymbols: {
        type: Map,
        of: String,
        default: new Map(),
    },
    winner: {
        type: String,
        enum: ["X", "O", "draw", null],
        default: null,
    },
    createdAt: {
        type: Date,
        default: Date.now,
        expires: 3600, // Auto-delete after 1 hour
    },
})

export const GameRoom = mongoose.model("GameRoom", gameRoomSchema)
