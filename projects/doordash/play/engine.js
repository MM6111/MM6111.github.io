// Line-by-line JavaScript port of the unchanged Java engine in src/game/engine.
// Every class, field, override and quirk mirrors the Java source; tools/engine-diff
// runs this file against the real Java engine to prove they behave identically.

// ---- java.util.Random (exact algorithm) and Collections.shuffle ----
const MULT = 0x5DEECE66Dn, ADD = 0xBn, MASK = (1n << 48n) - 1n;
export class JavaRandom {
	constructor(seed) {
		if (seed === undefined) { // new Random(): unpredictable seed, as in Java
			const a = new Uint32Array(2); crypto.getRandomValues(a);
			seed = (BigInt(a[0]) << 32n) | BigInt(a[1]);
		}
		this.seed = (BigInt(seed) ^ MULT) & MASK;
	}
	next(bits) {
		this.seed = (this.seed * MULT + ADD) & MASK;
		return Number(BigInt.asIntN(32, this.seed >> BigInt(48 - bits)));
	}
	nextInt(bound) {
		let r = this.next(31);
		const m = bound - 1;
		if ((bound & m) === 0) return Number((BigInt(bound) * BigInt(r)) >> 31n);
		for (let u = r; ((u - (r = u % bound) + m) | 0) < 0; u = this.next(31)); // int overflow test, as in Java
		return r;
	}
}
export const Collections = {
	r: null, // like Collections.r: one Random created on first shuffle
	shuffle(list) {
		const rnd = this.r || (this.r = new JavaRandom());
		for (let i = list.length; i > 1; i--) {
			const j = rnd.nextInt(i);
			const t = list[i - 1]; list[i - 1] = list[j]; list[j] = t;
		}
	},
	nCopies(n, o) { return Array.from({ length: n }, () => o); },
};
const removeObject = (list, o) => { const i = list.indexOf(o); if (i >= 0) list.splice(i, 1); return i >= 0; };
const println = (s) => console.log(s);

// ---- game.engine.Constants / Role ----
export const Constants = {
	BOARD_SIZE: 100, BOARD_ROWS: 10, BOARD_COLS: 10,
	STARTING_POSITION: 0, WINNING_POSITION: 99,
	MONSTER_CELL_INDICES: [2, 18, 34, 54, 82, 88],
	CONVEYOR_CELL_INDICES: [6, 22, 44, 52, 66],
	SOCK_CELL_INDICES: [32, 42, 74, 84, 98],
	CARD_CELL_INDICES: [4, 12, 28, 36, 48, 56, 60, 76, 86, 90],
	WINNING_ENERGY: 1000, MIN_ENERGY: 0,
	SLIP_PENALTY: 100,
	MULTITASKER_BONUS: 200,
	SCHEMER_STEAL: 10,
	POWERUP_COST: 500,
};
export const Role = Object.freeze({ SCARER: 'SCARER', LAUGHER: 'LAUGHER' });
const roleValueOf = (s) => {
	if (!Object.prototype.hasOwnProperty.call(Role, s)) throw new Error('No enum constant game.engine.Role.' + s);
	return Role[s];
};

// ---- exceptions ----
export class GameActionException extends Error {}
export class InvalidMoveException extends GameActionException {
	constructor(message = 'Invalid move attempted') { super(message); this.name = 'InvalidMoveException'; }
}
export class InvalidTurnException extends GameActionException {
	constructor(message = 'Action done on wrong turn') { super(message); this.name = 'InvalidTurnException'; }
}
export class OutOfEnergyException extends GameActionException {
	constructor(message = 'Not Enough Energy for Power Up') { super(message); this.name = 'OutOfEnergyException'; }
}
export class InvalidCSVFormat extends Error { // extends IOException in Java
	constructor(inputLine) { super('Invalid input detected while reading csv file, input = \n' + inputLine); this.inputLine = inputLine; this.name = 'InvalidCSVFormat'; }
}

// ---- monsters ----
export class Monster {
	#name; #description; #role; #originalRole; #energy; #position; #frozen; #shielded; #confusionTurns;
	constructor(name, description, originalRole, energy) {
		this.#name = name;
		this.#description = description;
		this.#role = originalRole;
		this.#originalRole = originalRole;
		this.#energy = energy;
		this.#position = 0;
		this.#frozen = false;
		this.#shielded = false;
		this.#confusionTurns = 0;
	}
	getName() { return this.#name; }
	getDescription() { return this.#description; }
	getRole() { return this.#role; }
	setRole(role) { this.#role = role; }
	getOriginalRole() { return this.#originalRole; }
	getEnergy() { return this.#energy; }
	setEnergy(energy) { this.#energy = Math.max(Constants.MIN_ENERGY, energy); }
	getPosition() { return this.#position; }
	setPosition(position) { this.#position = position % Constants.BOARD_SIZE; }
	isFrozen() { return this.#frozen; }
	setFrozen(frozen) { this.#frozen = frozen; }
	isShielded() { return this.#shielded; }
	setShielded(shielded) { this.#shielded = shielded; }
	getConfusionTurns() { return this.#confusionTurns; }
	setConfusionTurns(confusionTurns) { this.#confusionTurns = confusionTurns; }
	executePowerupEffect(opponentMonster) { throw new Error('abstract'); }
	isConfused() { return this.#confusionTurns > 0; }
	move(distance) { this.setPosition(this.getPosition() + distance); }
	alterEnergy(energy) {
		if (this.#shielded && energy < 0) {
			println(this.#name + "'s shield blocked " + (-energy) + ' damage!');
			this.#shielded = false;
		}
		else
			this.setEnergy(this.getEnergy() + energy);
	}
	decrementConfusion() {
		if (this.isConfused()) {
			this.setConfusionTurns(this.getConfusionTurns() - 1);
			if (!this.isConfused())
				this.setRole(this.#originalRole);
		}
	}
	compareTo(other) { return this.#position - other.#position; }
}

export class Dasher extends Monster {
	#momentumTurns = 0;
	getMomentumTurns() { return this.#momentumTurns; }
	setMomentumTurns(m) { this.#momentumTurns = m; }
	executePowerupEffect(opponentMonster) {
		this.setMomentumTurns(3);
		println(this.getName() + ' activated Momentum Rush! 3x speed for 3 turns!');
	}
	move(distance) {
		if (this.#momentumTurns > 0) {
			println(this.getName() + ' using Momentum! (' + this.#momentumTurns + ' turns left)');
			this.#momentumTurns--;
			distance *= 3;
		}
		else
			distance *= 2;
		super.move(distance);
	}
}

export class Dynamo extends Monster {
	executePowerupEffect(opponentMonster) { opponentMonster.setFrozen(true); }
	setEnergy(energy) { super.setEnergy(this.getEnergy() + (energy - this.getEnergy()) * 2); }
}

export class MultiTasker extends Monster {
	#normalSpeedTurns = 0;
	getNormalSpeedTurns() { return this.#normalSpeedTurns; }
	setNormalSpeedTurns(n) { this.#normalSpeedTurns = n; }
	executePowerupEffect(opponentMonster) {
		this.setNormalSpeedTurns(2);
		println(this.getName() + ' activated Focus Mode! Normal speed for 2 turns!');
	}
	setEnergy(energy) { super.setEnergy(energy + Constants.MULTITASKER_BONUS); }
	move(distance) {
		if (this.getNormalSpeedTurns() > 0) {
			println(this.getName() + ' using Focus Mode! (' + this.#normalSpeedTurns + ' turns left)');
			this.setNormalSpeedTurns(this.getNormalSpeedTurns() - 1);
		}
		else
			distance = Math.trunc(distance / 2);
		super.move(distance);
	}
}

export class Schemer extends Monster {
	setEnergy(energy) { super.setEnergy(energy + Constants.SCHEMER_STEAL); }
	executePowerupEffect(opponentMonster) {
		println(this.getName() + ' uses Chain Attack!');
		let totalStolen = this.#stealEnergyFrom(opponentMonster);
		for (const target of Board.getStationedMonsters()) {
			totalStolen += this.#stealEnergyFrom(target);
			println('  -> Stole from ' + target.getName());
		}
		this.setEnergy(this.getEnergy() + totalStolen);
		println('Total stolen: ' + totalStolen + ' energy!');
	}
	#stealEnergyFrom(target) {
		const stolen = Math.min(Constants.SCHEMER_STEAL, target.getEnergy());
		target.setEnergy(target.getEnergy() - stolen);
		return stolen;
	}
}

// ---- cards ----
export class Card {
	#name; #description; #rarity; #lucky;
	constructor(name, description, rarity, lucky) {
		this.#name = name; this.#description = description; this.#rarity = rarity; this.#lucky = lucky;
	}
	getName() { return this.#name; }
	getDescription() { return this.#description; }
	getRarity() { return this.#rarity; }
	isLucky() { return this.#lucky; }
	performAction(player, opponent) { throw new Error('abstract'); }
}

export class ConfusionCard extends Card {
	#duration;
	constructor(name, description, rarity, duration) { super(name, description, rarity, false); this.#duration = duration; }
	getDuration() { return this.#duration; }
	performAction(player, opponent) {
		player.setConfusionTurns(this.getDuration());
		opponent.setConfusionTurns(this.getDuration());
		const playerRole = player.getRole();
		player.setRole(opponent.getRole());
		opponent.setRole(playerRole);
	}
}

export class EnergyStealCard extends Card {
	#energy;
	constructor(name, description, rarity, energy) { super(name, description, rarity, true); this.#energy = energy; }
	getEnergy() { return this.#energy; }
	performAction(player, opponent) {
		const opponentEnergyBefore = opponent.getEnergy();
		const toSteal = Math.min(this.getEnergy(), opponentEnergyBefore);
		this.modifyCanisterEnergy(opponent, -toSteal);
		if (opponent.getEnergy() === opponentEnergyBefore) {
			println(opponent.getName() + "'s shield blocked the energy steal!");
			return;
		}
		this.modifyCanisterEnergy(player, toSteal);
		println(player.getName() + ' stole ' + toSteal + ' energy from ' + opponent.getName() + '!');
	}
	modifyCanisterEnergy(monster, canisterValue) { monster.alterEnergy(canisterValue); }
}

export class ShieldCard extends Card {
	constructor(name, description, rarity) { super(name, description, rarity, true); }
	performAction(player, opponent) {
		if (opponent.isShielded())
			opponent.setShielded(false);
		player.setShielded(true);
		println(player.getName() + ' is now protected by a shield!');
		println('The shield will block the next negative effect!');
	}
}

export class StartOverCard extends Card {
	performAction(player, opponent) {
		(this.isLucky() ? opponent : player).setPosition(Constants.STARTING_POSITION);
	}
}

export class SwapperCard extends Card {
	constructor(name, description, rarity) { super(name, description, rarity, true); }
	performAction(player, opponent) {
		if (player.compareTo(opponent) < 0) {
			const playerPosition = player.getPosition();
			player.setPosition(opponent.getPosition());
			opponent.setPosition(playerPosition);
			println('Swapped positions! ' + player.getName() + ' and ' + opponent.getName());
		}
	}
}

// ---- cells ----
export class Cell {
	#name; #monster;
	constructor(name) { this.#name = name; this.#monster = null; }
	getName() { return this.#name; }
	getMonster() { return this.#monster; }
	setMonster(monster) { this.#monster = monster; }
	isOccupied() { return this.#monster != null; }
	onLand(landingMonster, opponentMonster) { this.setMonster(landingMonster); }
}

export class CardCell extends Cell {
	onLand(landingMonster, opponentMonster) {
		super.onLand(landingMonster, opponentMonster);
		const card = Board.drawCard();
		card.performAction(landingMonster, opponentMonster);
	}
}

export class TransportCell extends Cell {
	#effect;
	constructor(name, effect) { super(name); this.#effect = effect; }
	getEffect() { return this.#effect; }
	transport(monster) { monster.setPosition(monster.getPosition() + this.getEffect()); }
	onLand(landingMonster, opponentMonster) {
		super.onLand(landingMonster, opponentMonster);
		this.transport(landingMonster);
	}
}

export class ConveyorBelt extends TransportCell {}

export class ContaminationSock extends TransportCell {
	transport(monster) {
		super.transport(monster);
		this.modifyCanisterEnergy(monster, -Constants.SLIP_PENALTY);
	}
	modifyCanisterEnergy(monster, canisterValue) { monster.alterEnergy(canisterValue); }
}

export class DoorCell extends Cell {
	#role; #energy; #activated;
	constructor(name, role, energy) { super(name); this.#role = role; this.#energy = energy; this.#activated = false; }
	getRole() { return this.#role; }
	getEnergy() { return this.#energy; }
	isActivated() { return this.#activated; }
	setActivated(a) { this.#activated = a; }
	onLand(landingMonster, opponentMonster) {
		super.onLand(landingMonster, opponentMonster);
		if (this.isActivated())
			return;
		println(landingMonster.getName() + ' landed on ' + this.#role + ' door!');
		const wasShielded = landingMonster.isShielded();
		this.modifyCanisterEnergy(landingMonster, this.#energy);
		if (wasShielded && landingMonster.getRole() !== this.#role)
			return;
		for (const monster of Board.getStationedMonsters()) {
			if (monster.getRole() === landingMonster.getRole()) {
				this.modifyCanisterEnergy(monster, this.#energy);
				println('  -> ' + monster.getName() + ' got ' + this.#energy + ' energy!');
			}
		}
		this.setActivated(true);
	}
	modifyCanisterEnergy(monster, canisterValue) {
		monster.alterEnergy(this.#role === monster.getRole() ? canisterValue : -canisterValue);
	}
}

export class MonsterCell extends Cell {
	#cellMonster;
	constructor(name, cellMonster) { super(name); this.#cellMonster = cellMonster; }
	getCellMonster() { return this.#cellMonster; }
	onLand(landingMonster, opponentMonster) {
		super.onLand(landingMonster, opponentMonster);
		const cellMonster = this.#cellMonster;
		if (cellMonster.getRole() === landingMonster.getRole()) {
			println(landingMonster.getName() + ' encountered ally ' + cellMonster.getName() + '!');
			landingMonster.executePowerupEffect(opponentMonster);
		}
		else {
			if (landingMonster.getEnergy() > cellMonster.getEnergy()) {
				const landingEnergy = landingMonster.getEnergy();
				const cellEnergy = cellMonster.getEnergy();
				const diff = landingEnergy - cellEnergy;
				landingMonster.alterEnergy(-diff);
				cellMonster.alterEnergy(diff);
				println('Energy swapped between ' + landingMonster.getName() + ' and ' + cellMonster.getName());
			}
		}
	}
}

// ---- game.engine.dataloader.DataLoader ----
// String.split(",") as Java does it: trailing empty strings are dropped.
const javaSplit = (s) => { const a = s.split(','); while (a.length && a[a.length - 1] === '') a.pop(); return a; };
// BufferedReader.readLine over the file, looping while ready().
const lines = (text) => { const a = text.split(/\r\n|\r|\n/); if (a.length && a[a.length - 1] === '') a.pop(); return a; };
const parseInt32 = (s) => { if (!/^[+-]?\d+$/.test(s)) throw new Error('NumberFormatException: For input string: "' + s + '"'); return parseInt(s, 10); };
const parseBoolean = (s) => s != null && s.toLowerCase() === 'true';

export const DataLoader = {
	files: {}, // filled with the verbatim CSV files: cards.csv, cells.csv, monsters.csv
	readCards() {
		const cards = [];
		for (const nextLine of lines(this.files['cards.csv'])) {
			const data = javaSplit(nextLine);
			if (data.length !== 4 && data.length !== 5) {
				println(data.length);
				throw new InvalidCSVFormat(nextLine);
			}
			const cardType = data[0];
			let card;
			switch (cardType) {
				case 'SWAPPER': card = new SwapperCard(data[1], data[2], parseInt32(data[3])); break;
				case 'ENERGYSTEAL': card = new EnergyStealCard(data[1], data[2], parseInt32(data[3]), parseInt32(data[4])); break;
				case 'STARTOVER': card = new StartOverCard(data[1], data[2], parseInt32(data[3]), parseBoolean(data[4])); break;
				case 'SHIELD': card = new ShieldCard(data[1], data[2], parseInt32(data[3])); break;
				case 'CONFUSION': card = new ConfusionCard(data[1], data[2], parseInt32(data[3]), parseInt32(data[4])); break;
				default: throw new InvalidCSVFormat('Unknown card type: ' + cardType);
			}
			cards.push(card);
		}
		return cards;
	},
	readCells() {
		const cells = [];
		for (const nextLine of lines(this.files['cells.csv'])) {
			const data = javaSplit(nextLine);
			if (data.length !== 2 && data.length !== 3)
				throw new InvalidCSVFormat(nextLine);
			let cell;
			if (data.length === 2)
				cell = parseInt32(data[1]) > 0 ? new ConveyorBelt(data[0], parseInt32(data[1])) : new ContaminationSock(data[0], parseInt32(data[1]));
			else
				cell = new DoorCell(data[0], roleValueOf(data[1]), parseInt32(data[2]));
			cells.push(cell);
		}
		return cells;
	},
	readMonsters() {
		const monsters = [];
		for (const nextLine of lines(this.files['monsters.csv'])) {
			const data = javaSplit(nextLine);
			if (data.length !== 5)
				throw new InvalidCSVFormat(nextLine);
			const monsterType = data[0];
			let monster;
			switch (monsterType) {
				case 'DYNAMO': monster = new Dynamo(data[1], data[2], roleValueOf(data[3]), parseInt32(data[4])); break;
				case 'DASHER': monster = new Dasher(data[1], data[2], roleValueOf(data[3]), parseInt32(data[4])); break;
				case 'MULTITASKER': monster = new MultiTasker(data[1], data[2], roleValueOf(data[3]), parseInt32(data[4])); break;
				case 'SCHEMER': monster = new Schemer(data[1], data[2], roleValueOf(data[3]), parseInt32(data[4])); break;
				default: throw new InvalidCSVFormat('Unknown monster type: ' + monsterType);
			}
			monsters.push(monster);
		}
		return monsters;
	},
};

// ---- game.engine.Board ----
export class Board {
	#boardCells;
	static #stationedMonsters;
	static #originalCards;
	static cards;
	static landedPos = 0;
	static drawnCard = null;

	constructor(readCards) {
		this.#boardCells = Array.from({ length: Constants.BOARD_ROWS }, () => new Array(Constants.BOARD_COLS).fill(null));
		Board.#stationedMonsters = [];
		Board.#originalCards = readCards;
		Board.cards = [];
		this.#setCardsByRarity();
		Board.reloadCards();
	}
	getBoardCells() { return this.#boardCells; }
	static getStationedMonsters() { return Board.#stationedMonsters; }
	static setStationedMonsters(s) { Board.#stationedMonsters = s; }
	static getOriginalCards() { return Board.#originalCards; }
	static getCards() { return Board.cards; }
	static setCards(cards) { Board.cards = cards; }
	#indexToRowCol(index) {
		const cols = Constants.BOARD_COLS;
		const row = Math.trunc(index / cols);
		let col = index % cols;
		if (row % 2 === 1)
			col = cols - 1 - col;
		return [row, col];
	}
	#getCell(index) { const pos = this.#indexToRowCol(index); return this.#boardCells[pos[0]][pos[1]]; }
	#setCell(index, cell) { const pos = this.#indexToRowCol(index); this.#boardCells[pos[0]][pos[1]] = cell; }
	initializeBoard(specialCells) {
		const doorCells = [], conveyorCells = [], contaminationCells = [];
		for (const cell of specialCells) {
			if (cell instanceof DoorCell) doorCells.push(cell);
			else if (cell instanceof ConveyorBelt) conveyorCells.push(cell);
			else if (cell instanceof ContaminationSock) contaminationCells.push(cell);
		}
		for (let i = 0; i < Constants.BOARD_SIZE; i++)
			this.#setCell(i, (i % 2 === 0) ? new Cell('Normal Rest Corridor') : removeFirst(doorCells));
		for (const cardIndex of Constants.CARD_CELL_INDICES)
			this.#setCell(cardIndex, new CardCell('Card Cell'));
		for (const conveyorIndex of Constants.CONVEYOR_CELL_INDICES)
			this.#setCell(conveyorIndex, removeFirst(conveyorCells));
		for (const contaminationIndex of Constants.SOCK_CELL_INDICES)
			this.#setCell(contaminationIndex, removeFirst(contaminationCells));
		const stationed = Board.#stationedMonsters;
		for (let i = 0; i < stationed.length; i++) {
			const monster = stationed[i];
			monster.setPosition(Constants.MONSTER_CELL_INDICES[i]);
			this.#setCell(Constants.MONSTER_CELL_INDICES[i], new MonsterCell(monster.getName(), monster));
		}
	}
	#setCardsByRarity() {
		const expandedCards = [];
		for (const card of Board.#originalCards)
			expandedCards.push(...Collections.nCopies(card.getRarity(), card));
		Board.#originalCards = expandedCards;
	}
	static reloadCards() {
		Board.cards = [...Board.#originalCards];
		Collections.shuffle(Board.cards);
	}
	static drawCard() {
		if (Board.cards.length === 0)
			Board.reloadCards();
		Board.drawnCard = Board.cards.shift();
		return Board.drawnCard;
	}
	moveMonster(currentMonster, roll, opponentMonster) {
		const oldRole = currentMonster.getRole();
		const oldPosition = currentMonster.getPosition();
		currentMonster.move(roll);
		Board.landedPos = currentMonster.getPosition();
		this.#getCell(currentMonster.getPosition()).onLand(currentMonster, opponentMonster);
		if (currentMonster.getPosition() === opponentMonster.getPosition()) {
			currentMonster.setPosition(oldPosition);
			throw new InvalidMoveException('Cannot land on opponent!');
		}
		if (currentMonster.isConfused() && currentMonster.getRole() === oldRole) {
			currentMonster.decrementConfusion();
			opponentMonster.decrementConfusion();
		}
		this.#updateMonsterPositions(currentMonster, opponentMonster);
	}
	#updateMonsterPositions(player, opponent) {
		for (let i = 0; i < Constants.BOARD_SIZE; i++)
			this.#getCell(i).setMonster(null);
		this.#getCell(player.getPosition()).setMonster(player);
		this.#getCell(opponent.getPosition()).setMonster(opponent);
	}
}
// ArrayList.remove(0): throws on an empty list, like Java.
function removeFirst(list) {
	if (list.length === 0) throw new Error('IndexOutOfBoundsException: Index 0 out of bounds for length 0');
	return list.shift();
}

// ---- game.engine.Game ----
export class Game {
	#board; #allMonsters; #player; #opponent; #current; #lastDiceRoll = 0;
	static newRandom = () => new JavaRandom(); // rollDice's `new Random()`

	constructor(playerRole) {
		this.#board = new Board(DataLoader.readCards());
		this.#allMonsters = DataLoader.readMonsters();
		this.#player = this.#selectRandomMonsterByRole(playerRole);
		this.#opponent = this.#selectRandomMonsterByRole(playerRole === Role.SCARER ? Role.LAUGHER : Role.SCARER);
		this.#current = this.#player;
		removeObject(this.#allMonsters, this.#player);
		removeObject(this.#allMonsters, this.#opponent);
		Board.setStationedMonsters(this.#allMonsters);
		this.#board.initializeBoard(DataLoader.readCells());
	}
	getBoard() { return this.#board; }
	getAllMonsters() { return this.#allMonsters; }
	getPlayer() { return this.#player; }
	getOpponent() { return this.#opponent; }
	getCurrent() { return this.#current; }
	getNotCurrent() {
		if (this.getCurrent().getName() === this.getPlayer().getName())
			return this.getOpponent();
		return this.getPlayer();
	}
	setCurrent(current) { this.#current = current; }
	getLastDiceRoll() { return this.#lastDiceRoll; }
	#selectRandomMonsterByRole(role) {
		Collections.shuffle(this.#allMonsters);
		return this.#allMonsters.find(m => m.getRole() === role) ?? null;
	}
	#getCurrentOpponent() { return this.#current === this.#player ? this.#opponent : this.#player; }
	#rollDice() {
		const rand = Game.newRandom();
		const roll = rand.nextInt(6) + 1;
		this.#lastDiceRoll = roll;
		return roll;
	}
	usePowerup() {
		if (this.#current.getEnergy() < Constants.POWERUP_COST)
			throw new OutOfEnergyException('Not enough energy to use powerup');
		this.#current.executePowerupEffect(this.#getCurrentOpponent());
		this.#current.setEnergy(this.#current.getEnergy() - Constants.POWERUP_COST);
	}
	playTurn() {
		if (this.#current.isFrozen()) {
			println(this.#current.getName() + ' is frozen! Turn skipped.');
			this.#current.setFrozen(false);
			this.#switchTurn();
			return;
		}
		const roll = this.#rollDice();
		this.#board.moveMonster(this.#current, roll, this.#getCurrentOpponent());
		this.#switchTurn();
	}
	#switchTurn() { this.setCurrent(this.#getCurrentOpponent()); }
	#checkWinCondition(monster) {
		return monster.getPosition() === Constants.WINNING_POSITION &&
			monster.getEnergy() >= Constants.WINNING_ENERGY;
	}
	getWinner() {
		if (this.#checkWinCondition(this.#player)) return this.#player;
		if (this.#checkWinCondition(this.#opponent)) return this.#opponent;
		return null;
	}
}
