import java.lang.reflect.Field;
import java.net.URLDecoder;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import javafx.application.*;
import javafx.event.Event;
import javafx.scene.*;
import javafx.scene.control.*;
import javafx.scene.image.ImageView;
import javafx.scene.input.*;
import javafx.scene.layout.*;
import javafx.stage.*;

// Drives the real JavaFX GameController with a scripted list of actions and prints the
// visible UI state after each one settles. ui-diff.py does the same in the browser.
public class UiDiff extends Application {
    static Stage stage; static Object ctl, view;
    static Object f(Object o, String n) throws Exception { Field x = o.getClass().getDeclaredField(n); x.setAccessible(true); return x.get(o); }
    static String base(String url) {
        if (url == null) return "-";
        String u = URLDecoder.decode(url, java.nio.charset.StandardCharsets.UTF_8).replace(' ', '_');
        String[] p = u.split("/");
        String b = p[p.length - 1].replaceAll("\\.(png|jpeg|webp)$", "");
        String d = p[p.length - 2];
        return (d.equals("resources") ? "" : d + "/") + b;
    }
    static void walk(Node n, List<String> out) throws Exception {
        if (n == view.getClass().getMethod("getMuteButton").invoke(view)) return; // left out of the browser version on request
        if (n instanceof Labeled) { out.add("T:" + ((Labeled) n).getText()); return; }
        if (n instanceof ImageView) { ImageView iv = (ImageView) n; out.add("I:" + (iv.getImage() == null ? "-" : base(iv.getImage().getUrl()))); return; }
        if (n instanceof ProgressBar) { out.add("P:" + String.format(Locale.ROOT, "%.4f", ((ProgressBar) n).getProgress())); return; }
        if (n instanceof ScrollPane) { walk(((ScrollPane) n).getContent(), out); return; }
        if (n instanceof TextArea) { out.add("A:" + ((TextArea) n).getText().replace("\n", "|")); return; }
        if (n instanceof Parent) for (Node c : ((Parent) n).getChildrenUnmodifiable()) walk(c, out);
    }
    static String dump() throws Exception {
        StringBuilder sb = new StringBuilder();
        sb.append("TITLE ").append(stage.getTitle()).append('\n');
        Parent root = stage.getScene().getRoot();
        Object rc = view.getClass().getMethod("getRootContainer").invoke(view);
        if (root == rc) {
            sb.append("SCENE game\n");
            BorderPane win = (BorderPane) view.getClass().getMethod("getGameWindow").invoke(view);
            sb.append("HEADER ").append(((Label) view.getClass().getMethod("getHeaderLabel").invoke(view)).getText()).append('\n');
            sb.append("DICE ").append(((Label) view.getClass().getMethod("getDiceLabel").invoke(view)).getText()).append('\n');
            sb.append("ROLLDIS ").append(((Button) view.getClass().getMethod("getRollDiceButton").invoke(view)).isDisabled()).append('\n');
            sb.append("CARD ").append(((Label) f(view, "cardNameLabel")).getText()).append(" | ").append(((Label) f(view, "cardEffectLabel")).getText()).append('\n');
            sb.append("LOG ").append(((TextArea) f(view, "actionLog")).getText().replace("\n", "|")).append('\n');
            for (String side : new String[]{"LEFT", "RIGHT"}) {
                List<String> o = new ArrayList<>();
                walk(side.equals("LEFT") ? win.getLeft() : win.getRight(), o);
                sb.append(side).append(' ').append(String.join(" ; ", o)).append('\n');
            }
            StringBuilder b = new StringBuilder("BOARD");
            for (Node cell : ((GridPane) f(view, "boardGrid")).getChildren()) {
                StackPane s = (StackPane) cell;
                ImageView icon = (ImageView) s.getChildren().get(2);
                HBox h = (HBox) s.getChildren().get(s.getChildren().size() - 1);
                b.append(' ').append(GridPane.getColumnIndex(s)).append(',').append(GridPane.getRowIndex(s)).append(':')
                 .append(icon.getId() == null ? "" : icon.getId()).append(':').append(icon.getImage() == null ? "-" : base(icon.getImage().getUrl())).append(':');
                for (Node t : h.getChildren()) b.append('[').append(t.getId()).append(']');
            }
            sb.append(b).append('\n');
        } else {
            List<String> o = new ArrayList<>();
            walk(root, o);
            sb.append("SCENE other\nTEXT ").append(String.join(" ; ", o)).append('\n');
        }
        for (Window w : Window.getWindows()) if (w != stage && w instanceof Stage) {
            List<String> o = new ArrayList<>();
            walk(((Stage) w).getScene().getRoot(), o);
            sb.append("WINDOW ").append(((Stage) w).getTitle()).append(" : ").append(String.join(" ; ", o)).append('\n');
        }
        return sb.toString();
    }
    static boolean busy() throws Exception {
        if (stage.getScene().getRoot() != view.getClass().getMethod("getRootContainer").invoke(view)) return false;
        Pane overlay = (Pane) f(view, "overlayPane");
        for (Node n : overlay.getChildren()) if (n instanceof ImageView) return true;
        if (!((Pane) view.getClass().getMethod("getCardPileLayer").invoke(view)).getChildren().isEmpty()) return true;
        return ((Node) view.getClass().getMethod("getGameWindow").invoke(view)).getTranslateY() != 0;
    }
    static <T> T fx(Callable<T> c) throws Exception {
        CompletableFuture<T> r = new CompletableFuture<>();
        Platform.runLater(() -> { try { r.complete(c.call()); } catch (Throwable e) { r.completeExceptionally(e); } });
        return r.get(30, TimeUnit.SECONDS);
    }
    // a handler exception escapes fire(), as it escapes a real click to the event loop's printer
    static void fire(String getter) throws Exception {
        fx(() -> { try { ((Button) view.getClass().getMethod(getter).invoke(view)).fire(); } catch (RuntimeException e) { System.err.println("HANDLER EXCEPTION " + e); } return null; });
    }

    public void start(Stage s) throws Exception {
        stage = s;
        Field rf = Collections.class.getDeclaredField("r"); rf.setAccessible(true); rf.set(null, new Random(Long.getLong("seed", 12345)));
        Class.forName("game.engine.DiceSeeds").getDeclaredField("n").setAccessible(true);
        ctl = Class.forName("game.controller.GameController").getDeclaredConstructor().newInstance();
        ((Application) ctl).start(s);
        view = f(ctl, "gameView");
        List<String> actions = Arrays.asList(Files.readString(Paths.get(System.getProperty("actions"))).trim().split("\\s+"));
        new Thread(() -> {
            try {
                StringBuilder out = new StringBuilder();
                boolean scarer = !"L".equals(System.getProperty("start")), lastB = false;
                int i = 0;
                for (String a : actions) {
                    String scene = fx(() -> dump()).contains("SCENE game") ? "game" : fx(() -> dump()).contains("Return to Main Menu") ? "victory" : "menu";
                    if (scene.equals("victory") && out.toString().endsWith("")) { if (lastB) break; }
                    String act = scene.equals("victory") ? "B" : scene.equals("menu") ? (scarer ? "S" : "L") : a;
                    lastB = act.equals("B");
                    if (act.equals("S") || act.equals("L")) scarer = !scarer;
                    switch (act) {
                        case "S": fire("getScarerButton"); break;
                        case "L": fire("getLaugherButton"); break;
                        case "B": fire("getBackButton"); break;
                        case "R": fire("getRollDiceButton"); break;
                        case "P": fire("getUsePowerupButton"); break;
                        case "E": case "W": {
                            KeyCode k = act.equals("E") ? KeyCode.E : KeyCode.W;
                            fx(() -> { Event.fireEvent(stage.getScene().getRoot(), new KeyEvent(KeyEvent.KEY_PRESSED, "", "", k, false, false, false, false)); return null; });
                            break;
                        }
                    }
                    String prev = "", cur;
                    while (true) {
                        Thread.sleep(250);
                        cur = fx(() -> busy() ? null : dump());
                        if (cur != null && cur.equals(prev)) break;
                        prev = cur == null ? "" : cur;
                    }
                    out.append("== ").append(i++).append(' ').append(act).append('\n').append(cur);
                    // close every popup window through its own button
                    fx(() -> {
                        for (Window w : new ArrayList<>(Window.getWindows())) if (w != stage) {
                            Node c = ((BorderPane) ((Stage) w).getScene().getRoot()).getCenter();
                            ((Button) c).fire();
                        }
                        return null;
                    });
                }
                Files.writeString(Paths.get(System.getProperty("out")), out.toString());
            } catch (Throwable e) { e.printStackTrace(); }
            Platform.exit();
        }).start();
    }
    public static void main(String[] a) { launch(a); }
}
