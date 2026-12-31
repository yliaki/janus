// Janus split-screen mod for Pratfall, loaded by the game's own mod loader
// (mods/janus_coop, AutoLoad). Configured by environment variables that
// handlers/pratfall/handler.js sets; does nothing without JANUS_PRATFALL_ROLE.
//
// Deliberately no Node subclass: Godot only calls _Process etc. on C# classes
// built with its source generators, so everything hangs off SceneTree signals.
using System;
using System.Reflection;
using Godot;

public static class ModEntry
{
	private static SceneTree _tree;
	private static string _role = "";      // "host" or "join"
	private static string _room = "";
	private static int _instance = 1, _players = 1;
	private static bool _autoConnect, _skipIntro, _muteMusic, _voiceChat;
	private static float _uiScale = 1f;    // 0 = auto

	public static void ModInit()
	{
		_role = Env("JANUS_PRATFALL_ROLE", "");
		if (_role == "")
			return;
		_room = Env("JANUS_PRATFALL_ROOM", "JANUSX");
		int.TryParse(Env("JANUS_PRATFALL_INSTANCE", "1"), out _instance);
		int.TryParse(Env("JANUS_PRATFALL_PLAYERS", "2"), out _players);
		_autoConnect = Env("JANUS_PRATFALL_AUTOCONNECT", "1") == "1";
		_skipIntro = Env("JANUS_PRATFALL_SKIP_INTRO", "1") == "1";
		_muteMusic = Env("JANUS_PRATFALL_MUTE_MUSIC", "0") == "1";
		_voiceChat = Env("JANUS_PRATFALL_VOICE", "0") == "1";
		string ui = Env("JANUS_PRATFALL_UISCALE", "auto");
		_uiScale = ui == "auto" ? 0f : float.TryParse(ui, System.Globalization.NumberStyles.Float,
			System.Globalization.CultureInfo.InvariantCulture, out float f) ? f : 1f;

		// No analytics consent dialog on a fresh profile (analytics stays off).
		typeof(MainMenuUIViewController)
			.GetField("_hasShownAnalyticsPopup", BindingFlags.Static | BindingFlags.NonPublic)
			?.SetValue(null, true);

		_tree = (SceneTree)Engine.GetMainLoop();
		_tree.NodeAdded += OnNodeAdded;
		_tree.ProcessFrame += OnFrame;
		Say($"role={_role} room={_room} instance={_instance} autoconnect={_autoConnect} uiscale={ui}");
	}

	public static void ModDestroy()
	{
		if (_tree == null)
			return;
		_tree.NodeAdded -= OnNodeAdded;
		_tree.ProcessFrame -= OnFrame;
	}

	private static string Env(string name, string fallback)
	{
		string v = OS.GetEnvironment(name);
		return string.IsNullOrEmpty(v) ? fallback : v;
	}

	private static void Say(string text) => GD.Print("[JanusCoop] " + text);

	// Before _Ready, so the intro builds its fade sequence with zero times.
	private static void OnNodeAdded(Node node)
	{
		if (_skipIntro && node is IntroSceneManager intro)
		{
			intro.InitialWaitTime = 0.0;
			intro.ShowTime = 0.0;
			intro.TimeBetween = 0.0;
			intro.FadeTime = 0.01;
			Say("intro skipped");
		}
	}

	private static ulong _nextSlow;

	private static void OnFrame()
	{
		try
		{
			ApplyUiScale();
			ulong now = Time.GetTicksMsec();
			if (now < _nextSlow)
				return;
			_nextSlow = now + 500;
			Audio();
			TrackLobby();
			Connect(now);
			SkipStory();
			PadPrompts();
		}
		catch (Exception e)
		{
			Say("error: " + e);
			_nextSlow = Time.GetTicksMsec() + 5000;
		}
	}

	// ---- button prompts ---------------------------------------------------

	private static ulong _promptsUntil;

	// Nobody has touched a pad yet when the lobby appears, so the HUD shows
	// keyboard keys (and the captured mouse can switch it back while loading).
	// A press of a button the game doesn't use switches it: repeated until it
	// took, during the first 20 seconds in the lobby.
	private static void PadPrompts()
	{
		if (_players < 2 || !InLobby || Input.GetConnectedJoypads().Count == 0)
			return;
		ulong now = Time.GetTicksMsec();
		if (_promptsUntil == 0)
			_promptsUntil = now + 20000;
		if (now > _promptsUntil || InputManager.IsInputSourceGamepad(InputManager.LastInputSource))
			return;
		int device = Input.GetConnectedJoypads()[0];
		foreach (bool pressed in new[] { true, false })
			Input.ParseInputEvent(new InputEventJoypadButton
			{
				Device = device, ButtonIndex = JoyButton.Paddle4, Pressed = pressed,
			});
	}

	// ---- the story comic a new player gets on entering the lobby -----------

	private static void SkipStory()
	{
		StoryPanelUIController story = StoryPanelUIController.Instance;
		if (!_skipIntro || story == null || !GodotObject.IsInstanceValid(story)
			|| !story.IsInsideTree() || !story.IsVisible())
			return;
		// only the intro has buttons; the ending comic is left alone
		if (story.Controls == null || !story.Controls.Visible)
			return;
		story.Hide();
		Say("story intro skipped");
	}

	// ---- audio -----------------------------------------------------------

	private static bool _voiceDone;

	private static void Audio()
	{
		if (!SettingsManager.IsReady || SettingsManager.Current == null)
			return;
		if (!_voiceChat && !_voiceDone && SettingsManager.Current.Audio.IsVoiceChatEnabled)
		{
			// Players share a couch: voice chat only echoes.
			SettingsManager.Current.Audio.IsVoiceChatEnabled = false;
			Network.SetVoiceChatEnabled(false);
			SettingsManager.SaveSettings();
		}
		_voiceDone = true;
		if (_muteMusic)
		{
			// One soundtrack: the bus is muted here, the saved volume is untouched.
			int bus = AudioServer.GetBusIndex(Constants.MusicAudioChannelName);
			if (bus >= 0 && !AudioServer.IsBusMute(bus))
				AudioServer.SetBusMute(bus, true);
		}
	}

	// ---- UI scale --------------------------------------------------------

	// The game scales its UI with the window (canvas_items stretch, 3840x2160
	// base), so in a split-screen tile everything is half size. The wanted
	// factor is multiplied into the root window's ContentScaleFactor (on top of
	// the game's own UI Scale option) and lowered for a menu until none of its
	// buttons or texts sticks out of the window.
	private static float _fit = 1f;
	private static string _screenKey = "";
	private static ulong _nextFit, _fitFrom;
	private static int _strikes;
	private static bool _gaveUp;

	private static void ApplyUiScale()
	{
		Window root = _tree.Root;
		if (root == null || !SettingsManager.IsReady || SettingsManager.Current == null)
			return;
		ulong now = Time.GetTicksMsec();
		float wanted = _uiScale > 0f ? _uiScale : (_players > 1 ? 2f : 1f);

		UIViewControllerBase top = UIViewControllerManager.Instance?.GetTopViewController();
		string key = (top != null && GodotObject.IsInstanceValid(top) ? top.GetType().Name : "-")
			+ (InLobby ? "+lobby " : " ") + root.Size;
		if (key != _screenKey)
		{
			_screenKey = key;
			_fit = wanted;
			_strikes = 0;
			_gaveUp = false;
			_fitFrom = now + 700; // let the screen's fade/slide finish
		}

		float factor = SettingsManager.Current.Video.UIScale * _fit;
		if (Math.Abs(root.ContentScaleFactor - factor) > 0.001f)
			root.ContentScaleFactor = factor;

		if (_uiScale > 0f || now < _fitFrom || now < _nextFit)
			return;
		_nextFit = now + 150;
		// only menus (view controllers) are fitted: the HUD stays at full size
		if (top == null || !GodotObject.IsInstanceValid(top) || top.RootLayer == null)
			return;
		// The pause menu's buttons stay on screen; what sticks out of it in a
		// tile is a side panel that does so at the game's own size too.
		if (top is PauseMenuUIViewController || _gaveUp)
			return;
		Control culprit = FindOverflow(top.RootLayer, root.GetVisibleRect().Size);
		if (culprit == null)
		{
			_strikes = 0;
			return;
		}
		if (++_strikes < 2)
			return;
		_strikes = 0;
		if (_fit <= 1.001f)
			return;
		_fit = Math.Max(1f, _fit - 0.1f);
		if (_fit <= 1.001f && !_gaveUp)
		{
			// shrinking all the way did not help: keep the readable size
			_fit = wanted;
			_gaveUp = true;
		}
		Say($"ui scale {_fit:0.0} on {key}: {culprit.GetPath()} did not fit");
	}

	// The first visible button or text that is partly outside the window.
	private static Control FindOverflow(Node node, Vector2 view)
	{
		if (node is ScrollContainer || node is SubViewport
			|| (node is CanvasItem item && (!item.Visible || item.Modulate.A < 0.05f))
			|| (node is CanvasLayer layer && !layer.Visible))
			return null;
		string name = node.Name;
		if (name.Contains("Marker") || name.Contains("Ping") || name.Contains("NameTag") || name.Contains("Toast"))
			return null;
		if (node is Control c && (c is Button || (c is Label l && l.Text.Length > 0)
			|| (c is RichTextLabel r && r.Text.Length > 0)))
		{
			Transform2D t = c.GetGlobalTransformWithCanvas();
			Rect2 rect = t * new Rect2(Vector2.Zero, c.Size);
			var screen = new Rect2(Vector2.Zero, view);
			// entirely outside = parked off screen on purpose
			if (rect.Size.X > 1f && rect.Size.Y > 1f && screen.Intersects(rect)
				&& !screen.Grow(12f).Encloses(rect))
				return c;
		}
		foreach (Node child in node.GetChildren())
		{
			Control found = FindOverflow(child, view);
			if (found != null)
				return found;
		}
		return null;
	}

	// ---- getting into one game ------------------------------------------

	private static ulong _menuSince, _nextSearch;
	private static bool _done, _searching;
	private static ulong _lastLobby; // the lobby this joiner was last in
	private static int _tries;
	private static ulong _buttonOwner;

	private static bool InLobby => Network.LobbyManager != null && Network.LobbyManager.IsInLobby;

	private static void Connect(ulong now)
	{
		MainMenuUIViewController menu = MainMenuUIViewController.Instance;
		if (menu == null || !GodotObject.IsInstanceValid(menu) || !menu.IsInsideTree() || !menu.IsVisible())
		{
			_menuSince = 0;
			return;
		}
		AddButton(menu);
		if (InLobby)
		{
			_done = true;
			return;
		}
		HideExtras(menu);
		if (_menuSince == 0)
			_menuSince = now;
		if (!_autoConnect || (_role == "host" && _done) || now - _menuSince < 1000 || !Steamworks.SteamClient.IsValid)
			return;
		if (GameController.Instance == null || !GameController.Instance.CanAcceptNetworkInvites)
			return;
		if (_role == "host")
		{
			_done = true;
			Host(menu);
		}
		else
		{
			Search(now);
		}
	}

	private static void Host(MainMenuUIViewController menu)
	{
		Say("hosting room " + _room);
		menu.HostSession(NetworkBackendType.Native, _room, NetworkLobbyVisibility.Public);
	}

	// Runs in and out of the menu: which lobby we are in, to tell a host who
	// hosts again (a new lobby: follow) from a player who left on purpose.
	private static void TrackLobby()
	{
		if (InLobby && Network.LobbyManager.CurrentLobby is SteamNetworkLobby current)
		{
			_lastLobby = current.Lobby.Id.Value;
			_tries = 0;
		}
	}

	private static void Search(ulong now)
	{
		if (_searching || now < _nextSearch || _tries >= 5)
			return;
		_searching = true;
		SteamNetworkLobbyInterface.SearchLobby(_room, 1, (found, lobby) =>
		{
			_searching = false;
			_nextSearch = Time.GetTicksMsec() + 2000;
			MainMenuUIViewController menu = MainMenuUIViewController.Instance;
			if (!found || lobby == null || InLobby || menu == null
				|| !GodotObject.IsInstanceValid(menu) || !menu.IsVisible()
				|| lobby.Lobby.Id.Value == _lastLobby)
				return;
			// A failed join comes back to the menu and is tried again.
			_tries++;
			_nextSearch = Time.GetTicksMsec() + 15000;
			Say($"joining room {_room} (try {_tries})");
			menu.JoinSession(_room);
		});
	}

	// In a tile the news box covers the buttons (tall tiles) or is cut off
	// (wide ones), and "the player with the best PC should host" lies over the
	// logo. Discord opens no browser from here and costs the column a row.
	private static void HideExtras(MainMenuUIViewController menu)
	{
		if (_players < 2)
			return;
		foreach (Control box in new[] { menu.HostButtonInfoBoxRoot, menu.DemoInfoBox, menu.HalloweenInfoBox,
			menu.DiscordButton })
			if (box != null && GodotObject.IsInstanceValid(box))
				box.Visible = false;
	}

	// ---- main menu button ------------------------------------------------

	private static void AddButton(MainMenuUIViewController menu)
	{
		Button host = menu.HostButton;
		if (host == null || !GodotObject.IsInstanceValid(host) || _buttonOwner == host.GetInstanceId())
			return;
		_buttonOwner = host.GetInstanceId();
		var button = (Button)host.Duplicate((int)(Node.DuplicateFlags.Scripts | Node.DuplicateFlags.Groups));
		button.Name = "JanusSplitScreenButton";
		string text = _role == "host" ? "Host Split" : "Join Split";
		SetText(button, text);
		host.GetParent().AddChild(button);
		host.GetParent().MoveChild(button, host.GetIndex());
		// first in the list and focused, so it is on screen in a small tile
		menu.DefaultFocusControl = button;
		button.FocusNeighborBottom = button.GetPathTo(host);
		button.FocusNeighborTop = button.GetPath();
		host.FocusNeighborTop = host.GetPathTo(button);
		button.CallDeferred(Control.MethodName.GrabFocus);
		button.Pressed += () =>
		{
			MainMenuUIViewController m = MainMenuUIViewController.Instance;
			if (m == null || InLobby)
				return;
			if (_role == "host")
				Host(m);
			else
			{
				_tries = 0;
				_lastLobby = 0;
				_nextSearch = 0;
				_autoConnect = true;
				Say("waiting for the host's room " + _room);
			}
		};
		Say("main menu button added: " + text);
	}

	private static void SetText(Node node, string text)
	{
		if (node is Button b && b.Text != "")
			b.Text = text;
		else if (node is Label l)
			l.Text = text;
		foreach (Node child in node.GetChildren())
			SetText(child, text);
	}
}
