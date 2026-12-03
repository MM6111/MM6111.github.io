// JS half of the engine equivalence check. Usage: node engine-diff.mjs <games> <csvDir>
import { readFileSync } from 'node:fs';
import { JavaRandom, Collections, Game, Board, Role, DataLoader, DoorCell, TransportCell, MonsterCell, Dasher, MultiTasker } from '../../../projects/doordash/play/engine.js';

const [games, dir] = [Number(process.argv[2]), process.argv[3]];
const out = [];
for (const f of ['cards.csv', 'cells.csv', 'monsters.csv']) DataLoader.files[f] = readFileSync(dir + '/' + f, 'utf8');
console.log = (s) => out.push('> ' + s); // the engine's println lines are compared too
const mon = (m) => m.getName() + '|' + m.getRole() + '|' + m.getOriginalRole() + '|e=' + m.getEnergy() + '|p=' + m.getPosition()
	+ '|f=' + m.isFrozen() + '|s=' + m.isShielded() + '|c=' + m.getConfusionTurns()
	+ (m instanceof Dasher ? ' mom=' + m.getMomentumTurns() : m instanceof MultiTasker ? ' ns=' + m.getNormalSpeedTurns() : '');
const dump = (g, tag) => {
	const w = g.getWinner();
	out.push(`${tag} cur=${g.getCurrent().getName()} notcur=${g.getNotCurrent().getName()} dice=${g.getLastDiceRoll()} landed=${Board.landedPos} drawn=${Board.drawnCard ? Board.drawnCard.getName() : '-'} cards=${Board.getCards().length} winner=${w ? w.getName() : '-'}`);
	out.push('  P ' + mon(g.getPlayer()));
	out.push('  O ' + mon(g.getOpponent()));
	for (const m of Board.getStationedMonsters()) out.push('  S ' + mon(m));
	let b = '  B';
	for (const row of g.getBoard().getBoardCells()) for (const c of row) {
		b += ' ' + c.constructor.name[0] + (c.getMonster() ? ':' + c.getMonster().getName()[0] : '');
		if (c instanceof DoorCell) b += c.isActivated() ? '+' : '-';
	}
	out.push(b);
};
let roll = 0;
Game.newRandom = () => ({ nextInt: () => roll - 1 });
for (let n = 0; n < games; n++) {
	Collections.r = new JavaRandom(BigInt(n) * 31n + 7n);
	const act = new JavaRandom(n);
	const g = new Game(n % 2 === 0 ? Role.SCARER : Role.LAUGHER);
	out.push('GAME ' + n);
	out.push(g.getBoard().getBoardCells().flat().map(c => c.constructor.name + ':' + c.getName()
		+ (c instanceof DoorCell ? ':' + c.getRole() + ':' + c.getEnergy() : '')
		+ (c instanceof TransportCell ? ':' + c.getEffect() : '')
		+ (c instanceof MonsterCell ? ':' + c.getCellMonster().getName() : '')).join(','));
	dump(g, 'init');
	for (let step = 0; step < 400 && g.getWinner() == null; step++) {
		const k = act.nextInt(100);
		let tag;
		try {
			if (k < 80) { roll = act.nextInt(6) + 1; tag = 'roll' + roll; g.playTurn(); }
			else if (k < 92) { tag = 'power'; g.usePowerup(); }
			else if (k < 97) { tag = 'cheatE'; g.getCurrent().alterEnergy(500); }
			else { tag = 'cheatW'; g.getCurrent().setPosition(99); }
		} catch (e) { tag = 'EX ' + e.name + ': ' + e.message; }
		dump(g, step + ' ' + tag);
	}
}
process.stdout.write(out.join('\n') + '\n');
