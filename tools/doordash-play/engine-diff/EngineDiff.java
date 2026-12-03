import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

import game.engine.Board;
import game.engine.Game;
import game.engine.Role;
import game.engine.cells.*;
import game.engine.monsters.*;

// Drives the real Java engine with seeded shuffles and scripted actions and prints its
// full state after every step. engine-diff.mjs does the same with web/engine.js; the
// two outputs must be identical.
public class EngineDiff {
    static StringBuilder out = new StringBuilder();

    static String mon(Monster m) {
        String extra = m instanceof Dasher ? " mom=" + ((Dasher) m).getMomentumTurns()
                : m instanceof MultiTasker ? " ns=" + ((MultiTasker) m).getNormalSpeedTurns() : "";
        return m.getName() + "|" + m.getRole() + "|" + m.getOriginalRole() + "|e=" + m.getEnergy() + "|p=" + m.getPosition()
                + "|f=" + m.isFrozen() + "|s=" + m.isShielded() + "|c=" + m.getConfusionTurns() + extra;
    }

    static void dump(Game g, String tag) {
        out.append(tag).append(" cur=").append(g.getCurrent().getName()).append(" notcur=").append(g.getNotCurrent().getName())
           .append(" dice=").append(g.getLastDiceRoll()).append(" landed=").append(Board.landedPos)
           .append(" drawn=").append(Board.drawnCard == null ? "-" : Board.drawnCard.getName())
           .append(" cards=").append(Board.getCards().size())
           .append(" winner=").append(g.getWinner() == null ? "-" : g.getWinner().getName()).append('\n');
        out.append("  P ").append(mon(g.getPlayer())).append('\n');
        out.append("  O ").append(mon(g.getOpponent())).append('\n');
        for (Monster m : Board.getStationedMonsters()) out.append("  S ").append(mon(m)).append('\n');
        StringBuilder b = new StringBuilder("  B");
        Cell[][] cells = g.getBoard().getBoardCells();
        for (int i = 0; i < 10; i++) for (int j = 0; j < 10; j++) {
            Cell c = cells[i][j];
            b.append(' ').append(c.getClass().getSimpleName().charAt(0)).append(c.getMonster() == null ? "" : ":" + c.getMonster().getName().charAt(0));
            if (c instanceof DoorCell) b.append(((DoorCell) c).isActivated() ? "+" : "-");
        }
        out.append(b).append('\n');
    }

    public static void main(String[] args) throws Exception {
        int games = Integer.parseInt(args[0]);
        java.io.PrintStream real = System.out;
        // the engine's println lines are compared too
        System.setOut(new java.io.PrintStream(new java.io.OutputStream() {
            StringBuilder line = new StringBuilder();
            public void write(int c) { if (c == '\n') { out.append("> ").append(line).append('\n'); line.setLength(0); } else line.append((char) c); }
        }, true, "UTF-8"));
        Field rf = Collections.class.getDeclaredField("r"); rf.setAccessible(true);
        Field dice = Game.class.getDeclaredField("lastDiceRoll"); dice.setAccessible(true);
        for (int n = 0; n < games; n++) {
            rf.set(null, new Random(n * 31L + 7));
            Random act = new Random(n);
            Game g = new Game(n % 2 == 0 ? Role.SCARER : Role.LAUGHER);
            out.append("GAME ").append(n).append('\n');
            Cell[][] cells = g.getBoard().getBoardCells();
            for (int i = 0; i < 10; i++) for (int j = 0; j < 10; j++) {
                Cell c = cells[i][j];
                out.append(c.getClass().getSimpleName()).append(':').append(c.getName());
                if (c instanceof DoorCell) out.append(':').append(((DoorCell) c).getRole()).append(':').append(((DoorCell) c).getEnergy());
                if (c instanceof TransportCell) out.append(':').append(((TransportCell) c).getEffect());
                if (c instanceof MonsterCell) out.append(':').append(((MonsterCell) c).getCellMonster().getName());
                out.append(i == 9 && j == 9 ? "\n" : ",");
            }
            dump(g, "init");
            for (int step = 0; step < 400 && g.getWinner() == null; step++) {
                int k = act.nextInt(100);
                String tag;
                try {
                    if (k < 80) {
                        int roll = act.nextInt(6) + 1;
                        tag = "roll" + roll;
                        // Game.playTurn with this roll in place of new Random()
                        Monster cur = g.getCurrent();
                        if (cur.isFrozen()) { System.out.println(cur.getName() + " is frozen! Turn skipped."); cur.setFrozen(false); g.setCurrent(g.getNotCurrent()); }
                        else { dice.set(g, roll); Monster opp = g.getNotCurrent(); g.getBoard().moveMonster(cur, roll, opp); g.setCurrent(opp); }
                    } else if (k < 92) { tag = "power"; g.usePowerup(); }
                    else if (k < 97) { tag = "cheatE"; g.getCurrent().alterEnergy(500); }
                    else { tag = "cheatW"; g.getCurrent().setPosition(99); }
                } catch (Exception e) { tag = "EX " + e.getClass().getSimpleName() + ": " + e.getMessage(); }
                dump(g, step + " " + tag);
            }
        }
        real.print(out);
    }
}
