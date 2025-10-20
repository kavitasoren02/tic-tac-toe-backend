export class GameLogic {
    static initializeBoard() {
        return Array(9).fill(null)
    }

    static makeMove(board, position, symbol) {
        if (board[position] !== null) {
            return { valid: false, board }
        }

        const newBoard = [...board]
        newBoard[position] = symbol
        return { valid: true, board: newBoard }
    }

    static checkGameEnd(board) {
        const winningCombinations = [
            [0, 1, 2],
            [3, 4, 5],
            [6, 7, 8],
            [0, 3, 6],
            [1, 4, 7],
            [2, 5, 8],
            [0, 4, 8],
            [2, 4, 6],
        ]

        for (const combo of winningCombinations) {
            const [a, b, c] = combo
            if (board[a] && board[a] === board[b] && board[a] === board[c]) {
                return { ended: true, winner: board[a] }
            }
        }

        if (board.every((cell) => cell !== null)) {
            return { ended: true, winner: "draw" }
        }

        return { ended: false, winner: null }
    }
}
