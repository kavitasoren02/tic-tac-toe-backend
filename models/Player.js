import mongoose from "mongoose"

const playerSchema = new mongoose.Schema({
    socketId: String,
    name: String,
    roomId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "GameRoom",
    },
    symbol: {
        type: String,
        enum: ["X", "O"],
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
})

export const Player = mongoose.model("Player", playerSchema)
