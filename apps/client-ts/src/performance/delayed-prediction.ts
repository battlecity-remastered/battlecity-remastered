import type { KnownEventPayloadByType } from "@battlecity/protocol";
import {
    advancePredictedMovement,
    reconcilePredictedMovement
} from "../app/movement-prediction.js";
import type { ClientState } from "../app/state.js";

// Replay a reliable 20 Hz authority one simulation second behind a 60 Hz
// input stream. Echoing saved poses isolates the cost of a correct prediction.
export const createDelayedPredictionReplay = (state: ClientState) => {
    type Player =
        KnownEventPayloadByType["players.snapshot"]["players"][number];
    const history: Player[] = [];
    return {
        advance(frame: number): Player | undefined {
            state.controls.moveForward = frame % 240 < 120;
            state.controls.moveBackward = !state.controls.moveForward;
            advancePredictedMovement(state, 1000 / 60);
            const { id, city, x, y, direction } = state.local;
            history.push({
                id: id!,
                city,
                direction,
                offset: { x, y },
                movementAck: { seq: state.movement.nextSeq - 1, direction }
            });
            const confirmed = history.length > 60 ? history.shift() : undefined;
            return frame % 3 === 0 ? confirmed : undefined;
        },
        acknowledge(player: Player): void {
            reconcilePredictedMovement(state, player);
        }
    };
};
