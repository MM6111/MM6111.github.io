// GameView.java and GameController.java, ported method by method to the browser.
// The engine (engine.js) is a verified port of game.engine; this file draws it the way
// the JavaFX view does and wires the same controls, animations, messages and cheats.
import * as E from './engine.js';
import { CSV, RESOURCES } from './data.js';
import {
	el, ImageView, fitSize, setProp, Interpolator, ScaleTransition, TranslateTransition, FadeTransition,
	PauseTransition, PathTransition, SequentialTransition, Stage, Scene, ImageCursor, installTooltip,
	modenaBase, modenaRoot, accentBar, setMainStage, fitDesktop, IllegalArgumentException, TITLE_H,
} from './fx.js';

const { Game, Board, Role, Constants, CardCell, ContaminationSock, ConveyorBelt, DoorCell, MonsterCell, Cell,
	SwapperCard, ShieldCard, StartOverCard, ConfusionCard, EnergyStealCard,
	Dasher, Dynamo, MultiTasker, Schemer, InvalidMoveException, OutOfEnergyException } = E;
Object.assign(E.DataLoader.files, CSV);

// ---------- JavaFX node helpers ----------
const label = (text, style) => { const l = el('span', 'fx-label', text); if (style) l.style.cssText = style; return l; };
function button(text, { base, style } = {}) {
	const b = el('button', 'fx-button' + (style ? ' flat' : ''));
	b.type = 'button';
	b.append(el('span', 'fx-button-text', text));
	if (base) b.style.cssText += modenaBase(base);
	if (style) {
		b.style.cssText += style;
		// -fx-background-insets 0 0 -1 0: the flat colour reaches 1px below the button
		const sh = `0 1px 0 ${b.style.backgroundColor}`;
		b.style.boxShadow = sh;
		b.style.setProperty('--flat-shadow', sh);
	}
	b.setOnAction = (f) => { b._onAction = f; };
	// An exception in a JavaFX handler is printed to the terminal and the app carries on; the
	// one the game hits (Return to Main Menu, see declareWinner) is handled the same way, silently.
	b.addEventListener('click', (e) => {
		try { b._onAction?.(e); } catch (err) { if (!(err instanceof IllegalArgumentException)) throw err; }
	});
	b.setGraphic = (g) => b.replaceChildren(g);
	b.setText = (t) => b.replaceChildren(el('span', 'fx-button-text', t));
	b.setDisable = (d) => { b.disabled = d; };
	return b;
}
const vbox = (gap, cls = '') => { const v = el('div', 'fx-vbox ' + cls); v.style.gap = gap + 'px'; return v; };
const hbox = (gap, cls = '') => { const h = el('div', 'fx-hbox ' + cls); h.style.gap = gap + 'px'; return h; };
const pad = (n, t, r = t, b = t, l = r) => { n.style.padding = `${t}px ${r}px ${b}px ${l}px`; };
// DropShadow effects, as CSS. JavaFX radius r (three-pass box) ~ Gaussian sigma r/2.
const textShadow = (n, s) => { n.style.textShadow = s || ''; };

// ---------- GameView ----------
class GameView {
	CELL_SIZE = 80;
	imageCache = new Map();

	constructor() {
		this.gameTitle = label('DooRDasH: Scare vs Laugh Touchdown');
		this.gameTitle.classList.add('title');
		this.scarerButton = button('Play as SCARER', { base: '#4a235a' });
		this.laugherButton = button('Play as LAUGHER', { base: '#f1c40f' });
		this.instructionsButton = button('Instructions', { base: '#b3b3b3' });

		this.scarerButton.style.cssText += 'font-size:18px;--text:white;font-weight:bold;';
		this.laugherButton.style.cssText += 'font-size:18px;--text:black;font-weight:bold;';
		this.instructionsButton.style.cssText += 'font-size:18px;--text:black;font-weight:bold;';

		// -fx-font-family Impact, 60px, #9ACD32 (a Label ignores -fx-stroke). "DooRDasH Title" is Impact where it is
		// installed and Anton elsewhere, so phones show the whole title instead of a wider fallback cut to "Touch...".
		this.gameTitle.style.cssText += "font-family:'DooRDasH Title',Impact,'Haettenschweiler','Arial Narrow Bold',sans-serif;font-size:60px;color:#9ACD32;";

		const titleZoomIn = new ScaleTransition(200, this.gameTitle);
		titleZoomIn.setToX(1.15);
		titleZoomIn.setToY(1.15);
		const titleZoomOut = new ScaleTransition(200, this.gameTitle);
		titleZoomOut.setToX(1.0);
		titleZoomOut.setToY(1.0);

		// DropShadow #ff4000, radius 25, spread 0.5
		const titleGlow = '0 0 6px #ff4000, 0 0 12px #ff4000, 0 0 24px #ff4000';
		this.gameTitle.addEventListener('mouseenter', () => {
			titleZoomIn.playFromStart();
			textShadow(this.gameTitle, titleGlow);
		});
		this.gameTitle.addEventListener('mouseleave', () => {
			titleZoomOut.playFromStart();
			textShadow(this.gameTitle, null);
		});

		// DropShadow radius 5, offset 3,3, rgba(0,0,0,0.5)
		textShadow(this.gameTitle, '3px 3px 5px rgba(0,0,0,0.5)');
		pad(this.gameTitle, 200, 0, 0, 0);

		const cursorImage = this.getCachedImage('/resources/cursor-icon.png');
		this.imageCursor = new ImageCursor(cursorImage);
	}

	placeUIComponents() {
		const rootPane = el('div', 'fx-stack');
		this.mainMenuLayout = el('div', 'fx-borderpane');

		const bgImageView = new ImageView(this.getCachedImage('/resources/Welcome-Screen.jpeg'));
		bgImageView.node.classList.add('fill', 'layer'); // fitWidth/fitHeight bound to the root pane
		bgImageView.setPreserveRatio(false);
		bgImageView.node.style.width = bgImageView.node.style.height = '100%';
		bgImageView.node.style.objectFit = 'cover'; // JavaFX stretches the 2000x870 picture to the window; crop it instead

		const bgTransition = new FadeTransition(6000, bgImageView.node);
		bgTransition.setFromValue(0.5);
		bgTransition.setToValue(1.0);
		bgTransition.setAutoReverse(false);
		bgTransition.play();

		setProp(bgImageView.node, 'sx', 1.05);
		setProp(bgImageView.node, 'sy', 1.05);

		rootPane.addEventListener('mousemove', (event) => {
			const r = rootPane.getBoundingClientRect();
			const k = r.width / rootPane.offsetWidth;
			const windowWidth = rootPane.offsetWidth;
			const windowHeight = rootPane.offsetHeight;
			const centerX = windowWidth / 2;
			const centerY = windowHeight / 2;
			const mouseX = (event.clientX - r.left) / k;
			const mouseY = (event.clientY - r.top) / k;
			const intensity = 0.05;
			const shiftX = (centerX - mouseX) * intensity;
			const shiftY = (centerY - mouseY) * intensity;
			setProp(bgImageView.node, 'tx', shiftX);
			setProp(bgImageView.node, 'ty', shiftY);
		});

		const allButtons = vbox(30, 'center');
		const scarerAndLaugherButtons = hbox(30, 'center');

		this.addHoverAnimation(this.scarerButton);
		this.addHoverAnimation(this.laugherButton);
		this.addHoverAnimation(this.instructionsButton);

		scarerAndLaugherButtons.append(this.scarerButton, this.laugherButton);
		allButtons.append(scarerAndLaugherButtons, this.instructionsButton);

		this.gameTitle.classList.add('bp-top', 'al-center');
		allButtons.classList.add('bp-center-area');
		this.mainMenuLayout.append(this.gameTitle, allButtons);

		rootPane.append(bgImageView.node, this.mainMenuLayout);
		return rootPane;
	}

	addHoverAnimation(btn) {
		const scaleIn = new ScaleTransition(150, btn);
		scaleIn.setToX(1.1);
		scaleIn.setToY(1.1);
		const scaleOut = new ScaleTransition(150, btn);
		scaleOut.setToX(1.0);
		scaleOut.setToY(1.0);
		btn.addEventListener('mouseenter', () => {
			scaleIn.playFromStart();
			btn.classList.add('glow'); // new DropShadow(15, Color.WHITE)
		});
		btn.addEventListener('mouseleave', () => {
			scaleOut.playFromStart();
			btn.classList.remove('glow');
		});
	}

	getCachedImage(path) {
		if (!this.imageCache.has(path)) {
			const r = RESOURCES[path];
			this.imageCache.set(path, r ? { src: r.src, w: r.w, h: r.h } : null);
		}
		return this.imageCache.get(path);
	}

	loadTheBoard(boardCells, playerName, opponentName) {
		this.rootContainer = el('div', 'fx-stack');
		this.rootContainer.style.background = '#2c3e50';

		this.gameWindow = el('div', 'fx-borderpane fill');
		this.gameWindow.style.background = 'white';

		this.cardPileLayer = el('div', 'fx-pane fill');

		this.mainBoardContainer = el('div', 'board');
		this.boardGrid = el('div', 'grid');
		this.overlayPane = el('div', 'overlay');
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('width', '800');
		svg.setAttribute('height', '800');
		svg.setAttribute('viewBox', '0 0 800 800');
		this.overlayPane.append(svg);

		const playerImage = new ImageView();
		const opponentImage = new ImageView();
		playerImage.setFitWidth(35);
		playerImage.setFitHeight(35);
		opponentImage.setFitWidth(35);
		opponentImage.setFitHeight(35);
		playerImage.node._id = playerName;
		playerImage.setImage(this.getCachedImage(this.returnMonsterImagePath(playerName)));
		opponentImage.node._id = opponentName;
		opponentImage.setImage(this.getCachedImage(this.returnMonsterImagePath(opponentName)));

		const frag = document.createDocumentFragment();
		for (let i = 0; i < 10; i++) {
			for (let j = 0; j < 10; j++) {
				const currentCell = boardCells[i][j];
				const cellStackPane = el('div', 'cell');

				// Rectangle 80x80, arcs 15, stroke #2c3e50 2.0 (centred, so 82x82 laid out)
				const background = el('div', 'cell-bg');

				const cellNumber = (i % 2 === 0) ? (i * 10) + j : (i * 10) + (9 - j);
				const cellIndex = label(String(cellNumber));
				cellIndex.classList.add('st-top-right');

				const cellIcon = new ImageView();
				cellIcon.setFitHeight(60);
				cellIcon.setFitWidth(60);
				cellIcon.node.classList.add('st-center');

				const monstersContainer = hbox(5, 'center st-fill');

				const doorEnergy = label('');
				doorEnergy.style.color = 'black';
				doorEnergy.classList.add('st-bottom-left');

				if (currentCell instanceof CardCell) {
					background.style.background = this.createTileGradient('#8E2DE2', '#4A00E0');
					cellIcon.setImage(this.getCachedImage('/resources/cards/card.png'));
				} else if (currentCell instanceof ContaminationSock) {
					background.style.background = this.createTileGradient('#ff9966', '#ff5e62');
					cellIcon.setImage(this.getCachedImage('/resources/transport/sock.png'));
					const effect = currentCell.getEffect();
					const endCoordinates = this.getEndRowAndColForTransport(effect, i, j);
					svg.append(this.drawDiagonalItem(i, j, endCoordinates[0], endCoordinates[1], 'red'));
				} else if (currentCell instanceof ConveyorBelt) {
					background.style.background = this.createTileGradient('#11998e', '#38ef7d');
					cellIcon.setImage(this.getCachedImage('/resources/transport/belt.png'));
					const effect = currentCell.getEffect();
					const endCoordinates = this.getEndRowAndColForTransport(effect, i, j);
					svg.append(this.drawDiagonalItem(i, j, endCoordinates[0], endCoordinates[1], 'blue'));
				} else if (currentCell instanceof DoorCell) {
					background.style.background = this.createTileGradient('#F2C94C', '#F2994A');
					if (currentCell.getRole() === Role.SCARER) {
						cellIcon.setImage(this.getCachedImage('/resources/door/scarer-door.png'));
						cellIcon.node._id = 'scarerDoor';
					} else {
						cellIcon.setImage(this.getCachedImage('/resources/door/laugher-door.png'));
						cellIcon.node._id = 'laugherDoor';
					}
					doorEnergy.textContent = '' + currentCell.getEnergy();
					cellIcon.setFitHeight(80);
				} else if (currentCell instanceof MonsterCell) {
					background.style.background = this.createTileGradient('#00c6ff', '#0072ff');
					const monsterCellName = currentCell.getCellMonster().getName();
					cellIcon.setImage(this.getCachedImage(this.returnMonsterImagePath(monsterCellName)));
				} else if (currentCell instanceof Cell) {
					background.style.background = this.createTileGradient('#e0e0e0', '#bdc3c7');
				}

				if (i === 0 && j === 0) monstersContainer.append(playerImage.node, opponentImage.node);

				if (!cellIcon.getImage()) cellIcon.node.classList.add('empty');
				cellStackPane.append(background, cellIndex, cellIcon.node, doorEnergy, monstersContainer);
				cellStackPane._col = j;
				cellStackPane._row = 9 - i;
				cellStackPane.style.left = j * 82 + 'px';
				cellStackPane.style.top = (9 - i) * 82 + 'px';
				frag.append(cellStackPane);
			}
		}
		this.boardGrid.append(frag);

		this.mainBoardContainer.append(this.boardGrid, this.overlayPane);

		const boardBaseSize = 10 * this.CELL_SIZE;
		const centerWrapper = el('div', 'center-wrapper bp-center-area');
		centerWrapper.append(this.mainBoardContainer);
		// Group + scale binding: min(width, height) / 800, the 800x800 box centred in the padded area
		const fit = () => {
			const w = centerWrapper.clientWidth, h = centerWrapper.clientHeight;
			const s = Math.min(w / boardBaseSize, h / boardBaseSize);
			const cx = 20 + (w - 40) / 2, cy = 10 + (h - 40) / 2;
			this.mainBoardContainer.style.transform = `translate(${cx - 400}px,${cy - 400}px) scale(${s})`;
		};
		new ResizeObserver(fit).observe(centerWrapper);

		this.headerLabel = label('Player 1 : ' + playerName);
		this.headerLabel.classList.add('bp-top', 'al-center');
		pad(this.headerLabel, 30, 0, 30, 0);
		this.headerLabel.style.cssText += 'font-size:18px;font-weight:bold;';

		this.gameWindow.append(centerWrapper, this.headerLabel);
		this.rootContainer.append(this.cardPileLayer, this.gameWindow);
	}

	animateCardDraw(card, remainingCards, onFinished) {
		const cardImagePath = this.getCardImagePath(card);
		const mainWindow = this.getGameWindow();
		const pileLayer = this.getCardPileLayer();
		pileLayer.replaceChildren();

		const visualCardsCount = (remainingCards > 18) ? 5 : (remainingCards > 9) ? 3 : 1;

		const deckVisual = el('div', 'fx-stack deck');
		deckVisual.style.left = '400px';
		deckVisual.style.top = '50px';

		const cardBackImg = this.getCachedImage('/resources/cards/card-back.png');
		for (let i = 0; i < visualCardsCount; i++) {
			const stackedCard = new ImageView(cardBackImg);
			stackedCard.setFitWidth(150);
			stackedCard.setFitHeight(220);
			setProp(stackedCard.node, 'tx', i * -2);
			setProp(stackedCard.node, 'ty', i * -2);
			deckVisual.append(stackedCard.node);
		}
		pileLayer.append(deckVisual);

		const drawnCard = new ImageView(cardBackImg);
		drawnCard.setFitWidth(200);
		drawnCard.setPreserveRatio(true);
		deckVisual.append(drawnCard.node);

		// A. Slide the main window down by 350 pixels
		const slideDown = new TranslateTransition(800, mainWindow);
		slideDown.setToY(350);
		slideDown.setInterpolator(Interpolator.EASE_OUT);
		// B. Move the drawn card up and out of the pile
		const pullCard = new TranslateTransition(500, drawnCard.node);
		pullCard.setByY(-50);
		pullCard.setByX(200);
		// C. The flip
		const flipPart1 = new ScaleTransition(250, drawnCard.node);
		flipPart1.setToX(0);
		flipPart1.setOnFinished(() => drawnCard.setImage(this.getCachedImage(cardImagePath)));
		const flipPart2 = new ScaleTransition(250, drawnCard.node);
		flipPart2.setToX(1);
		// D. Pause so the player can read the card
		const readingPause = new PauseTransition(2000);
		// E. Fade the card out
		const fadeCard = new FadeTransition(400, drawnCard.node);
		fadeCard.setToValue(0);
		// F. Slide the main window back up
		const slideUp = new TranslateTransition(800, mainWindow);
		slideUp.setToY(0);
		slideUp.setInterpolator(Interpolator.EASE_IN);

		const fullSequence = new SequentialTransition(slideDown, pullCard, flipPart1, flipPart2, readingPause, fadeCard, slideUp);
		fullSequence.setOnFinished(() => {
			pileLayer.replaceChildren();
			if (onFinished != null) onFinished();
		});
		fullSequence.play();
	}

	getCardImagePath(card) {
		if (card instanceof SwapperCard) return '/resources/cards/swap.png';
		if (card instanceof ShieldCard) return '/resources/cards/shield.png';
		if (card instanceof StartOverCard) return '/resources/cards/start-over.png';
		if (card instanceof ConfusionCard) return '/resources/cards/confusion.png';
		if (card instanceof EnergyStealCard) return '/resources/cards/steal.png';
		return '/resources/cards/card.png';
	}

	updateCardVBox(card) {
		this.cardNameLabel.textContent = card.getName();
		this.cardEffectLabel.textContent = card.getDescription();
	}

	getPixelsFromRowAndCol(row, col) {
		const visualRow = 9 - row;
		const x = (col * this.CELL_SIZE) + (this.CELL_SIZE / 2);
		const y = (visualRow * this.CELL_SIZE) + (this.CELL_SIZE / 2);
		return [x, y];
	}

	// Line with stroke width 8, dashes 10/5 and JavaFX's default square caps
	drawDiagonalItem(startRow, startCol, endRow, endCol, color) {
		const start = this.getPixelsFromRowAndCol(startRow, startCol);
		const end = this.getPixelsFromRowAndCol(endRow, endCol);
		const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
		line.setAttribute('x1', start[0]); line.setAttribute('y1', start[1]);
		line.setAttribute('x2', end[0]); line.setAttribute('y2', end[1]);
		line.setAttribute('stroke', color);
		line.setAttribute('stroke-width', '8');
		line.setAttribute('stroke-dasharray', '10 5');
		line.setAttribute('stroke-linecap', 'square');
		return line;
	}

	getEndRowAndColForTransport(effect, i, j) {
		const startIndex = (i % 2 === 0) ? (i * 10) + j : (i * 10) + (9 - j);
		const endIndex = startIndex + effect;
		return this.indexToRowCol(endIndex);
	}

	updateBoardAfterRoll(currentName, oldPosition, landedPosition, newPosition, onFinished) {
		const startRowAndCol = this.indexToRowColRespectingGridPane(oldPosition);
		const endRowAndCol = this.indexToRowColRespectingGridPane(newPosition);
		const oldStack = this.getNodeFromGridPane(this.boardGrid, startRowAndCol[1], startRowAndCol[0]);
		const newStack = this.getNodeFromGridPane(this.boardGrid, endRowAndCol[1], endRowAndCol[0]);
		const oldHBox = oldStack.lastElementChild;
		const newHBox = newStack.lastElementChild;
		let imageView = this.getNodeById(oldHBox, currentName);
		if (imageView == null) imageView = this.findMonsterImageViewOnBoard(currentName);
		if (imageView != null) {
			this.animateMonsterMovement(imageView, oldPosition, landedPosition, newPosition, oldHBox, newHBox, onFinished);
		} else {
			if (onFinished != null) onFinished();
		}
	}

	findMonsterImageViewOnBoard(monsterId) {
		for (const cell of this.boardGrid.children) {
			const last = cell.lastElementChild;
			if (last && last.classList.contains('fx-hbox')) {
				const found = this.getNodeById(last, monsterId);
				if (found) return found;
			}
		}
		return null;
	}

	animateMonsterMovement(realMonsterImg, startPos, landedPos, endPos, oldHBox, newHBox, onFinished) {
		realMonsterImg.remove();

		const real = realMonsterImg._view;
		const ghostImg = new ImageView(real.getImage());
		ghostImg.setFitWidth(real.getFitWidth());
		ghostImg.setFitHeight(real.getFitHeight());
		ghostImg.node.classList.add('ghost');
		this.overlayPane.append(ghostImg.node);

		const path = [];
		const halfCell = this.CELL_SIZE / 2.0;
		const startRc = this.indexToRowColRespectingGridPane(startPos);
		path.push([(startRc[1] * this.CELL_SIZE) + halfCell, (startRc[0] * this.CELL_SIZE) + halfCell]);

		const walkDistance = Math.abs(startPos - landedPos);
		if (walkDistance > 0) {
			const step = (startPos < landedPos) ? 1 : -1;
			for (let i = startPos + step; i !== landedPos + step; i += step) {
				const rc = this.indexToRowColRespectingGridPane(i);
				path.push([(rc[1] * this.CELL_SIZE) + halfCell, (rc[0] * this.CELL_SIZE) + halfCell]);
			}
		}
		const usedTransport = (landedPos !== endPos);
		if (usedTransport) {
			const endRc = this.indexToRowColRespectingGridPane(endPos);
			path.push([(endRc[1] * this.CELL_SIZE) + halfCell, (endRc[0] * this.CELL_SIZE) + halfCell]);
		}

		const pathTransition = new PathTransition();
		let durationMs = (walkDistance * 300) + (usedTransport ? 800 : 0);
		if (durationMs > 2500) durationMs = 2500;
		pathTransition.setDuration(durationMs);
		pathTransition.setPath(path);
		pathTransition.setNode(ghostImg.node);
		pathTransition.setOnFinished(() => {
			ghostImg.node.remove();
			newHBox.append(realMonsterImg);
			if (onFinished != null) onFinished();
		});
		pathTransition.play();
	}

	getNodeById(parentNode, id) {
		for (const node of parentNode.children) if (id === node._id) return node;
		return null;
	}

	createVictoryScreen(winner, loser) {
		const root = vbox(40, 'center');
		root.style.cssText += 'background-color:#2c3e50;padding:50px;';

		const titleLabel = label(winner.getName() + ' WINS!', "font-family:Impact,'Haettenschweiler','Arial Narrow Bold',sans-serif;font-size:80px;color:#f1c40f;");
		textShadow(titleLabel, '0 0 10px black'); // DropShadow radius 10, black

		const roleLabel = label('The Ultimate ' + winner.getRole() + '!', 'font-size:30px;color:white;font-weight:bold;');

		const statsBox = hbox(80, 'center');
		const winnerStats = vbox(10, 'center');
		const wName = label('Winner: ' + winner.getName(), 'font-size:24px;color:#2ecc71;font-weight:bold;');
		const wEnergy = label('Final Energy: ' + winner.getEnergy(), 'font-size:20px;color:white;');
		winnerStats.append(wName, wEnergy);
		const loserStats = vbox(10, 'center');
		const lName = label('Runner-up: ' + loser.getName(), 'font-size:24px;color:#e74c3c;font-weight:bold;');
		const lEnergy = label('Final Energy: ' + loser.getEnergy(), 'font-size:20px;color:#bdc3c7;');
		loserStats.append(lName, lEnergy);
		statsBox.append(winnerStats, loserStats);

		this.backButton = button('Return to Main Menu', { style: 'font-size:20px;background-color:#3498db;--text:white;font-weight:bold;padding:15px 30px;' });
		this.addHoverAnimation(this.backButton);

		root.append(titleLabel, roleLabel, statsBox, this.backButton);
		return root;
	}

	getNodeFromGridPane(gridPane, col, row) {
		for (const node of gridPane.children) if (node._col === col && node._row === row) return node;
		return null;
	}

	indexToRowCol(index) {
		const cols = Constants.BOARD_COLS;
		const row = Math.trunc(index / cols);
		let col = index % cols;
		if (row % 2 === 1) col = cols - 1 - col;
		return [row, col];
	}

	indexToRowColRespectingGridPane(index) {
		const cols = Constants.BOARD_COLS;
		const row = Math.trunc(index / cols);
		let col = index % cols;
		if (row % 2 === 1) col = cols - 1 - col;
		return [(9 - row), col];
	}

	// LinearGradient(0, 0, 1, 1, proportional): top-left to bottom-right of the tile
	createTileGradient(top, bottom) { return `linear-gradient(to bottom right, ${top}, ${bottom})`; }

	returnMonsterImagePath(monsterCellName) {
		let path = '';
		if (monsterCellName === 'James P. Sullivan') path = '/resources/monsters/james-p-sullivan.png';
		else if (monsterCellName === 'Mike Wazowski') path = '/resources/monsters/Mike-Wazowski.png';
		else if (monsterCellName === 'Randall Boggs') path = '/resources/monsters/randall-boggs.png';
		else if (monsterCellName === 'Celia Mae') path = '/resources/monsters/celia-mae.png';
		else if (monsterCellName === 'Roz') path = '/resources/monsters/Roz.png';
		else if (monsterCellName === 'Fungus') path = '/resources/monsters/Fungus.png';
		else if (monsterCellName === 'Henry J. Waternoose') path = '/resources/monsters/Henry J.Waternoose.png';
		else if (monsterCellName === 'Yeti') path = '/resources/monsters/Yeti.png';
		return path;
	}

	constructPanel(mainCardLabel, mainCard, stationedMonstersCards) {
		const panel = vbox(15, 'panel');
		pad(panel, 15);
		panel.style.width = '250px';

		const stationedMonsters = vbox(10);
		for (const card of stationedMonstersCards) stationedMonsters.append(card);

		const scroll = el('div', 'fx-scroll');
		scroll.tabIndex = 0;
		scroll.append(stationedMonsters);
		scroll.style.height = '400px'; // setPrefHeight(400)

		panel.append(label(mainCardLabel), mainCard, label('STATIONED MONSTERS'), scroll);
		return panel;
	}

	buildMonsterCard(monster, isMainPlayer) {
		const card = vbox(8, 'monster-card');

		const monsterImage = new ImageView();
		monsterImage.setImage(this.getCachedImage(this.returnMonsterImagePath(monster.getName())));
		monsterImage.setFitWidth(120);
		monsterImage.setFitHeight(120);
		monsterImage.setPreserveRatio(true);
		monsterImage.node.classList.add('shadowed'); // DropShadow radius 8, offsetY 3, rgba(0,0,0,0.4)

		const nameLabel = label(monster.getName() + ' (' + this.getMonsterType(monster) + ')');
		nameLabel.style.cssText = 'font-weight:bold;font-size:' + (isMainPlayer ? '16px;' : '12px;');
		nameLabel.classList.add('wrap');
		nameLabel.style.maxWidth = (isMainPlayer ? 180 : 130) + 'px';

		const roleLabel = label('Role: ' + monster.getRole());
		const positionLabel = label('Current Position: ' + monster.getPosition());

		const energyPercentage = Math.min(1.0, monster.getEnergy() / 1000.0);
		const energyBar = el('div', 'fx-progress');
		energyBar.style.width = (isMainPlayer ? 180 : 130) + 'px';
		energyBar.style.setProperty('--bar', accentBar(monster.getRole() === Role.SCARER ? '#9b59b6' : '#f1c40f'));
		const bar = el('div', 'bar');
		bar.style.setProperty('--p', energyPercentage);
		energyBar.append(bar);

		const energyText = label('Energy: ' + monster.getEnergy());

		const statusBox = hbox(10, 'center-left');
		let description = '';
		if (monster.isShielded()) {
			description += 'Blocks the next negative energy loss effect to the entire team\n';
			description += 'Doesn’t protect from schemer’s steal power\n';
			statusBox.append(this.createStatusBadge('/resources/icons/shield.png', '#2980b9', 0, description));
		}
		description = '';
		if (monster.isFrozen()) {
			description += 'Freezes a monster for 1 turn, Making them skip their entire next turn.';
			statusBox.append(this.createStatusBadge('/resources/icons/freeze.png', '#3498db', 0, description));
		}
		description = '';
		const confusedTurns = monster.getConfusionTurns();
		if (confusedTurns > 0) {
			description += 'Confused: Monster swap roles for ';
			description += confusedTurns + ' turns.';
			statusBox.append(this.createStatusBadge('/resources/icons/confused.png', '#e74c3c', confusedTurns, description));
		}
		description = '';
		if (monster instanceof Dasher) {
			const momentumTurns = monster.getMomentumTurns();
			if (momentumTurns > 0) {
				description += 'Gain 3x movement speed for the next ';
				description += momentumTurns + ' turns.';
				statusBox.append(this.createStatusBadge('/resources/icons/lightning.png', '#f1c40f', momentumTurns, description));
			}
		}
		description = '';
		if (monster instanceof MultiTasker) {
			const normalSpeedTurns = monster.getNormalSpeedTurns();
			if (normalSpeedTurns > 0) {
				description += 'Move at normal speed (not halved) for the next ';
				description += normalSpeedTurns + ' turns.';
				statusBox.append(this.createStatusBadge('/resources/icons/focus.png', '#f1c40f', normalSpeedTurns, description));
			}
		}

		card.append(monsterImage.node, nameLabel, roleLabel, positionLabel, energyBar, energyText);
		if (statusBox.children.length) card.append(statusBox);
		return card;
	}

	createStatusBadge(imagePath, colorHex, turns, tooltipText) {
		const badge = el('div', 'fx-stack badge');
		const icon = new ImageView(this.getCachedImage(imagePath));
		icon.setFitWidth(18);
		icon.setFitHeight(18);
		icon.setPreserveRatio(true);
		icon.node.classList.add('st-center');
		const background = el('div', 'circle st-center');
		background.style.background = colorHex;
		installTooltip(badge, tooltipText, 'font-size:12px;');
		if (turns > 0) {
			const turnLabel = label(String(turns), 'font-size:10px;font-weight:bold;color:white;background-color:black;border-radius:5px;padding:1px 3px 1px 3px;');
			turnLabel.classList.add('st-bottom-right');
			setProp(turnLabel, 'tx', 5);
			setProp(turnLabel, 'ty', 5);
			badge.append(background, icon.node, turnLabel);
		} else {
			badge.append(background, icon.node);
		}
		return badge;
	}

	getMonsterType(monster) {
		let result = '';
		if (monster instanceof Dynamo) result = 'Dynamo';
		else if (monster instanceof Dasher) result = 'Dasher';
		else if (monster instanceof MultiTasker) result = 'MultiTasker';
		else if (monster instanceof Schemer) result = 'Schemer';
		return result;
	}

	deactivateDoorOnTheBoard(doorPosition) {
		const doorRowAndCol = this.indexToRowColRespectingGridPane(doorPosition);
		const doorCellStack = this.getNodeFromGridPane(this.boardGrid, doorRowAndCol[1], doorRowAndCol[0]);
		const scarerDoor = this.getNodeById(doorCellStack, 'scarerDoor');
		const laugherDoor = this.getNodeById(doorCellStack, 'laugherDoor');
		if (this.getNodeById(doorCellStack, 'deactivated') == null) {
			if (scarerDoor != null) {
				scarerDoor._view.setImage(this.getCachedImage('/resources/door/black-door-open.png'));
				scarerDoor._id = 'deactivated';
			} else if (laugherDoor != null) {
				laugherDoor._view.setImage(this.getCachedImage('/resources/door/blue-open-door.png'));
				laugherDoor._id = 'deactivated';
			}
		}
	}

	generateBottomSection() {
		const bottomPanel = hbox(20, 'bottom-panel');

		const leftSection = vbox(10, 'center no-shrink');
		this.rollDiceButton = button('Roll Dice', { style: 'font-size:14px;background-color:#2ecc71;--text:white;font-weight:bold;' });
		this.usePowerupButton = button('Use Power Up', { style: 'font-size:14px;background-color:#3498db;--text:white;font-weight:bold;' });
		this.diceRollLabel = label('Dice: -', 'font-size:16px;font-weight:bold;');
		leftSection.append(this.rollDiceButton, this.usePowerupButton, this.diceRollLabel);

		// TextArea: not editable, wraps, pref height 100, grows to fill the row
		this.actionLog = el('textarea', 'fx-textarea');
		this.actionLog.readOnly = true;
		this.actionLog.spellcheck = false;
		this.actionLog.setAttribute('aria-label', 'Action log');
		this.actionLog.style.cssText = '--inner:#2c3e50;color:#ecf0f1;';

		this.cardViewer = vbox(5, 'center card-viewer');
		const cardHeader = label('Last Card Drawn', 'color:#7f8c8d;font-size:12px;');
		this.cardNameLabel = label('None', 'font-weight:bold;font-size:14px;color:#c0392b;');
		this.cardEffectLabel = label('No effect');
		this.cardEffectLabel.classList.add('wrap');
		this.cardEffectLabel.style.textAlign = 'center';
		this.cardViewer.append(cardHeader, this.cardNameLabel, this.cardEffectLabel);

		bottomPanel.append(leftSection, this.actionLog, this.cardViewer);
		return bottomPanel;
	}

	logAction(message) {
		say(message);
		this.actionLog.value += message + '\n';
		this.actionLog.scrollTop = this.actionLog.scrollHeight;
	}

	generateInstructionsPopup() {
		const popupLayout = vbox(20, 'instructions');
		pad(popupLayout, 20);
		popupLayout.style.width = '700px';
		const turnHeader = label('Turn Sequence', 'font-weight:bold;font-size:16px;');
		const howToWinHeader = label('How to Win', 'font-weight:bold;font-size:16px;');
		const steps = [
			'• Power Up (Optional): Before moving, you can choose to activate your special powerup if you have at least 500 energy.',
			'• Roll the Dice: Roll a 6-sided dice to determine how many cells you will move forward.',
			'• Move: Attempt to move to your new destination. If your final destination is currently occupied by your opponent, the move is invalid, you stay in your current position, and you must roll again.',
			'• Cell Action: If the destination cell is not occupied, you land on it and trigger any special effects the cell might have.',
			"• Turn Switch: Unless the win condition is met, your turn ends and it becomes the other player's turn.",
			"• To win the game, you must fulfill two conditions at the exact same time: you must land exactly on cell 99 (Boo's Door), and you must have 1000 energy or more in your canister.",
		].map(t => { const l = label(t); l.classList.add('wrap'); pad(l, 0, 0, 0, 20); return l; });
		popupLayout.append(turnHeader, ...steps.slice(0, 5), howToWinHeader, steps[5]);
		return popupLayout;
	}

	getScarerButton() { return this.scarerButton; }
	getLaugherButton() { return this.laugherButton; }
	getInstructionsButton() { return this.instructionsButton; }
	getRollDiceButton() { return this.rollDiceButton; }
	getUsePowerupButton() { return this.usePowerupButton; }
	getDiceLabel() { return this.diceRollLabel; }
	getBackButton() { return this.backButton; }
	getMainMenuLayout() { return this.mainMenuLayout; }
	getImageCursor() { return this.imageCursor; }
	getGameWindow() { return this.gameWindow; }
	getHeaderLabel() { return this.headerLabel; }
	getRootContainer() { return this.rootContainer; }
	getCardPileLayer() { return this.cardPileLayer; }
}

// A VBox narrower than its content: JavaFX shrinks every child by an equal share,
// none below its minimum height (VBox.growOrShrinkAreaHeights). Labels and images
// cannot shrink; a ProgressBar can go to 0, a ScrollPane to 36.
function shrinkVBox(box, gap, padY, mins) {
	const kids = [...box.children];
	const pref = kids.map(k => k.offsetHeight);
	const avail = box.clientHeight - padY - gap * (kids.length - 1);
	const used = pref.slice();
	let extra = avail - pref.reduce((a, b) => a + b, 0);
	if (extra >= 0) return used;
	const min = kids.map((k, i) => mins(k, pref[i]));
	const done = min.map(() => false);
	let n = kids.length;
	outer: while (Math.abs(extra) > 1 && n > 0) {
		const portion = extra / n;
		for (let i = 0; i < kids.length; i++) {
			if (done[i]) continue;
			const limit = min[i] - used[i];
			const change = Math.abs(limit) <= Math.abs(portion) ? limit : portion;
			used[i] += change;
			extra -= change;
			if (Math.abs(extra) < 1) break outer;
			if (Math.abs(change) < Math.abs(portion)) { done[i] = true; n--; }
		}
	}
	return used;
}
function layoutPanel(panel) {
	const [, card, , scroll] = panel.children;
	const bar = card.querySelector('.fx-progress');
	const barPref = bar.offsetHeight, cardPref = card.offsetHeight;
	const heights = shrinkVBox(panel, 15, 30, (k, p) => k === card ? p - barPref : k === scroll ? 36 : p);
	// the card's own VBox passes its shortfall to the only child that can shrink, the bar
	bar.style.height = Math.max(0, barPref - (cardPref - heights[1])) + 'px';
	card.style.height = heights[1] + 'px';
	scroll.style.height = heights[3] + 'px';
}

// ---------- GameController ----------
class GameController {
	start(primaryStage) {
		this.gameView = new GameView();
		const root = this.gameView.placeUIComponents();

		this.gameView.getScarerButton().setOnAction(() => {
			this.game = new Game(Role.SCARER);
			this.startTheGame(primaryStage);
		});
		this.gameView.getLaugherButton().setOnAction(() => {
			this.game = new Game(Role.LAUGHER);
			this.startTheGame(primaryStage);
		});
		this.gameView.getInstructionsButton().setOnAction(() => this.showInstructions());


		const scene = new Scene(root, 1000, 600);
		scene.setCursor(this.gameView.getImageCursor());
		primaryStage.setTitle('DooRDasH - Start Clocking In');
		primaryStage.setScene(scene);
		primaryStage.show();
	}

	startTheGame(primaryStage) {
		const game = this.game, gameView = this.gameView;
		gameView.loadTheBoard(game.getBoard().getBoardCells(), game.getPlayer().getName(), game.getOpponent().getName());
		gameView.getGameWindow().append(gameView.generateBottomSection());
		gameView.getGameWindow().lastElementChild.classList.add('bp-bottom');

		gameView.getRollDiceButton().setOnAction(() => {
			const current = game.getCurrent();
			const notCurrent = game.getNotCurrent();
			const name = current.getName();
			const oldPos = current.getPosition();
			const oldPosNotCurrent = notCurrent.getPosition();
			const oldEnergy = current.getEnergy();
			const oldRole = current.getRole();
			try {
				if (current.isFrozen()) {
					gameView.logAction(name + ' is Frozen! Turn Skipped.');
					game.playTurn();
					this.displayAlert('Ahh', 'Your turn was skipped as you were frozen.', 'OK');
					this.updateHeader();
					this.generateMonstersCards();
					return;
				}

				game.playTurn();

				const dice = game.getLastDiceRoll();
				const landedPos = Board.landedPos;
				const landedRowCol = gameView.indexToRowCol(landedPos);
				const finalPos = current.getPosition();
				const landedRowColFinal = gameView.indexToRowCol(finalPos);

				let tempCell = null;
				if (landedRowCol[0] < 10 && landedRowCol[1] < 10 && landedRowCol[0] >= 0 && landedRowCol[1] >= 0)
					tempCell = game.getBoard().getBoardCells()[landedRowCol[0]][landedRowCol[1]];
				const landedCell = tempCell;
				if (landedRowColFinal[0] < 10 && landedRowColFinal[1] < 10 && landedRowColFinal[0] >= 0 && landedRowColFinal[1] >= 0)
					tempCell = game.getBoard().getBoardCells()[landedRowColFinal[0]][landedRowColFinal[1]];
				const landedCellFinal = tempCell;

				const finalUpdates = () => {
					this.updateHeader();
					this.generateMonstersCards();
					if (landedCell instanceof DoorCell) this.deactivateDoorCell(landedPos);
					else if (landedCellFinal instanceof DoorCell) this.deactivateDoorCell(finalPos);
					if (game.getWinner() != null) this.declareWinner(primaryStage);
				};

				const moveOpponent = () => {
					if (oldPosNotCurrent !== notCurrent.getPosition())
						gameView.updateBoardAfterRoll(notCurrent.getName(), oldPosNotCurrent, oldPosNotCurrent, notCurrent.getPosition(), finalUpdates);
					else
						finalUpdates();
				};

				const completeTurnUpdates = () => {
					const newPos = current.getPosition();
					const newEnergy = current.getEnergy();
					const newRole = current.getRole();
					gameView.logAction(name + ' rolled a ' + dice + '.');
					if (landedCell instanceof ContaminationSock || landedCell instanceof ConveyorBelt)
						gameView.logAction(name + ' was transported to cell ' + newPos + '!');
					gameView.getDiceLabel().textContent = 'Dice: ' + dice;
					gameView.logAction(name + ' landed on a ' + this.getCellName(newPos) + '.');
					if (newEnergy > oldEnergy) gameView.logAction(name + ' gained ' + (newEnergy - oldEnergy) + ' energy.');
					else if (newEnergy < oldEnergy) gameView.logAction(name + ' lost ' + (oldEnergy - newEnergy) + ' energy.');
					if (oldRole !== newRole) gameView.logAction(name + "'s role was swapped to " + newRole + '!');
					gameView.updateBoardAfterRoll(current.getName(), oldPos, landedPos, newPos, moveOpponent);
				};

				if (landedCell instanceof CardCell || landedCellFinal instanceof CardCell) {
					const drawnCard = Board.drawnCard;
					const cardsRemaining = Board.getCards().length;
					gameView.getRollDiceButton().setDisable(true);
					gameView.animateCardDraw(drawnCard, cardsRemaining, () => {
						gameView.updateCardVBox(drawnCard);
						completeTurnUpdates();
						gameView.getRollDiceButton().setDisable(false);
					});
				} else {
					completeTurnUpdates();
				}
			} catch (e) {
				if (!(e instanceof InvalidMoveException)) throw e;
				gameView.logAction(name + " couldn't move: " + e.message);
				this.displayAlert('Invalid Move', 'Unable to move to this position, try again.', 'Try Again');
			}
		});

		gameView.getUsePowerupButton().setOnAction(() => {
			try {
				game.usePowerup();
				gameView.logAction(game.getCurrent().getName() + ' just used their Power Up!');
				this.generateMonstersCards();
			} catch (e) {
				if (!(e instanceof OutOfEnergyException)) throw e;
				gameView.logAction(game.getCurrent().getName() + " tried to use a Power Up but didn't have enough energy.");
				this.displayAlert('Out of Energy', 'Cannot Execute Powerup Effect Due to Low Canister Energy', 'OK');
			}
		});

		const gameScene = new Scene(gameView.getRootContainer(), 1000, 700);
		gameScene.addKeyFilter((event) => {
			const current = game.getCurrent();
			const oldPos = current.getPosition();
			let cheatUsed = false;
			const code = event.code;
			// --- CHEAT 1: Teleport to Cell 99 ---
			if (code === 'KeyW') {
				current.setPosition(99);
				cheatUsed = true;
			}
			// --- CHEAT 2: Add 500 Energy ---
			else if (code === 'KeyE') {
				current.alterEnergy(500);
				cheatUsed = true;
			}
			if (cheatUsed) {
				gameView.updateBoardAfterRoll(current.getName(), oldPos, current.getPosition(), current.getPosition(), () => {});
				this.generateMonstersCards();
				const winner = game.getWinner();
				if (winner != null) this.declareWinner(primaryStage);
				event.preventDefault();
			}
		});

		primaryStage.setScene(gameScene);
		// Generating left and right panels once the scene has its size
		this.generateMonstersCards(gameScene);
		primaryStage.show();
	}

	declareWinner(primaryStage) {
		const game = this.game, gameView = this.gameView;
		const winner = game.getWinner();
		const loser = (game.getPlayer().getName() === winner.getName()) ? game.getOpponent() : game.getPlayer();
		const root = gameView.createVictoryScreen(winner, loser);
		say(winner.getName() + ' wins!');
		gameView.getBackButton().setOnAction(() => {
			// In the JavaFX game this line throws: the menu layout is still inside the first
			// scene's root, so the button does nothing. Scene reproduces that check.
			const scene = new Scene(gameView.getMainMenuLayout(), 1000, 600);
			primaryStage.setScene(scene);
			primaryStage.setTitle('DooRDasH - Start Clocking In');
			primaryStage.show();
		});
		const victoryScene = new Scene(root, 1000, 600);
		primaryStage.setScene(victoryScene);
		primaryStage.setTitle('Congrats!!');
		primaryStage.show();
	}

	getCellName(pos) {
		let result = '';
		const boardCells = this.game.getBoard().getBoardCells();
		const posRowAndCol = this.gameView.indexToRowCol(pos);
		const cell = boardCells[posRowAndCol[0]][posRowAndCol[1]];
		if (cell instanceof CardCell) result = 'CARD CELL';
		else if (cell instanceof ConveyorBelt) result = 'CONVEYOR BELT';
		else if (cell instanceof ContaminationSock) result = 'CONTAMINATION SOCK';
		else if (cell instanceof DoorCell) result = cell.getRole() === Role.SCARER ? 'SCARER DOOR' : 'LAUGHER DOOR';
		else if (cell instanceof MonsterCell) result = 'MONSTER CELL : ' + cell.getName().toUpperCase();
		else result = 'NORMAL CELL';
		return result;
	}

	generateMonstersCards(scene) {
		const game = this.game, gameView = this.gameView;
		const playerCard = gameView.buildMonsterCard(game.getPlayer(), true);
		const opponentCard = gameView.buildMonsterCard(game.getOpponent(), true);
		const stationedMonstersCards = Board.getStationedMonsters().map(m => gameView.buildMonsterCard(m, false));
		const leftPanel = gameView.constructPanel('PLAYER', playerCard, stationedMonstersCards.slice(0, 3));
		const rightPanel = gameView.constructPanel('OPPONENT', opponentCard, stationedMonstersCards.slice(3, 6));
		const win = gameView.getGameWindow();
		win.querySelector(':scope > .bp-left')?.remove();
		win.querySelector(':scope > .bp-right')?.remove();
		leftPanel.classList.add('bp-left');
		rightPanel.classList.add('bp-right');
		win.append(leftPanel, rightPanel);
		if (scene) { win.append(win.querySelector(':scope > .bp-bottom')); scene.initialFocus = leftPanel.querySelector('.fx-scroll'); }
		layoutPanel(leftPanel);
		layoutPanel(rightPanel);
	}

	updateHeader() {
		let result = 'Player ';
		const currentName = this.game.getCurrent().getName();
		if (this.game.getPlayer().getName() === currentName) result += '1 Turn: ' + currentName;
		else result += '2 Turn: ' + currentName;
		this.gameView.getHeaderLabel().textContent = result;
		say(result);
	}

	deactivateDoorCell(doorPosition) { this.gameView.deactivateDoorOnTheBoard(doorPosition); }

	showInstructions() {
		const instructionsPopup = this.gameView.generateInstructionsPopup();
		const popupScene = new Scene(instructionsPopup);
		popupScene.setCursor(this.gameView.getImageCursor());
		const popupStage = new Stage();
		popupStage.setScene(popupScene);
		popupStage.sizeToScene();
		popupStage.setResizable(false);
		popupStage.setTitle('How to Play');
		popupStage.showAndWait();
	}

	displayAlert(title, message, closeBtnMsg) {
		const alertStage = new Stage();
		alertStage.setTitle(title);
		const lbl = label(message);
		const closeButton = button(closeBtnMsg);
		closeButton.setOnAction(() => alertStage.close());
		const pane = el('div', 'fx-borderpane alert');
		lbl.classList.add('bp-top');
		closeButton.classList.add('bp-center-area', 'al-center');
		pane.append(lbl, closeButton);
		const scene = new Scene(pane, 500, 100);
		alertStage.setScene(scene);
		alertStage.show();
	}
}

// Screen readers hear each action log line, each turn change and the winner. The region sits off screen
// outside the windows (scenes are replaced); the visible log stays a TextArea, as in JavaFX.
const spoken = document.createElement('div');
spoken.className = 'sr-only';
spoken.setAttribute('role', 'log');
spoken.setAttribute('aria-label', 'Game events');
document.body.append(spoken);
function say(text) {
	const p = document.createElement('p');
	p.textContent = text;
	spoken.append(p);
	while (spoken.childElementCount > 20) spoken.firstElementChild.remove();
}

// ---------- launch ----------
document.documentElement.style.cssText += modenaRoot();
const stage = new Stage({ main: true });
setMainStage(stage);
stage.onClose = () => {
	if (window.parent !== window) window.parent.postMessage('doordash:close', location.origin);
	else location.href = '../';
};
addEventListener('resize', fitDesktop);

// JavaFX loads Image objects before the window opens; wait for the menu's images the same way,
// then warm up every other image so the board and cards never pop in.
const load = (src) => new Promise((done) => { const i = new Image(); i.onload = i.onerror = () => (i.decode ? i.decode().catch(() => {}).then(done) : done()); i.src = src; });
// The start picture covers the 1000x600 menu scene (zoomed 1.05) that fitDesktop scales to the window, so a small
// screen needs fewer pixels: take the smallest copy that is still sharp. index.html preloads the same copy.
{
	const r = RESOURCES['/resources/Welcome-Screen.jpeg'];
	const k = Math.min(innerWidth / 1000, innerHeight / (600 + TITLE_H), 1.6);
	const need = 1.05 * Math.max(1000, 600 * r.w / r.h) * k * devicePixelRatio;
	const copy = (r.small || []).find(s => s.w >= need);
	if (copy) r.src = copy.src; // shortcut: chosen once at load; a window enlarged later keeps this copy, fine for a menu backdrop
}
const menu = ['/resources/Welcome-Screen.jpeg', '/resources/cursor-icon.png'].map(p => RESOURCES[p].src);
// The title is measured for "..." when the window opens, so its font has to be ready first.
const titleFont = document.fonts ? document.fonts.load('60px "DooRDasH Title"').catch(() => {}) : Promise.resolve();
Promise.race([Promise.all([...menu.map(load), titleFont]), new Promise(r => setTimeout(r, 4000))]).then(() => {
	document.getElementById('boot').hidden = true;
	new GameController().start(stage);
	const rest = Object.values(RESOURCES).map(r => r.src).filter(s => !menu.includes(s));
	const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
	idle(() => rest.forEach(load));
});
