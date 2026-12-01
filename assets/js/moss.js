    // The page background can be any color. Lime green (hue 120) is the site's text/accent color,
  // so when the background lands within 25 degrees of lime on the color wheel the lime text turns
  // black instead (the --lime-text variable). Grays have no real hue, so they never count.
  var LIME_HUE = 120;
  var LIME_HUE_MARGIN = 25; // degrees either side of lime (hues 95 to 145)
  function isNearLime(hexTripletColor) {
    var n = parseInt(hexTripletColor.substring(1), 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.1) return false; // too gray to have a recognizable hue
    var h;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = ((h * 60) + 360) % 360;
    return Math.abs(h - LIME_HUE) <= LIME_HUE_MARGIN;
  }
  function randomColor() {
        var color;
        color = Math.floor(Math.random() * 0x1000000); // integer between 0x0 and 0xFFFFFF
        color = color.toString(16); // convert to hex
        color = ("000000" + color).slice(-6); // pad with leading zeros
        color = "#" + color; // prepend #
        return color;
  }
  
  function invertColor(hexTripletColor) {
        var color = hexTripletColor;
        color = color.substring(1); // remove #
        color = parseInt(color, 16); // convert to integer
        color = 0xFFFFFF ^ color; // invert three bytes
        color = color.toString(16); // convert to hex
        color = ("000000" + color).slice(-6); // pad with leading zeros
        color = "#" + color; // prepend #
        return color;
    }

    var c1 = randomColor();

    // Lime text turns black when the background is within 25 degrees of lime
    var limeText = isNearLime(c1) ? "#000000" : "lime";
    document.documentElement.style.setProperty("--lime-text", limeText);
    // (boxes filled with the inverted color reset --lime-text to lime; fields on the page color restore this one)
    document.documentElement.style.setProperty("--lime-text-page", limeText);


    var c2 = invertColor(c1);

$(".modalContainer--dancingTriangle").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--mossComposite").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--marchComp3-6").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--marchComp3-8").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--marchComp3-18").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--marchComp3-31").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--beees01").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--beees02").css("box-shadow", "0px 0px 32px" + c2);
$(".modalContainer--beees03").css("box-shadow", "0px 0px 32px" + c2);

//dancing triangle scripts

var musicDT = [
  "../assets/audio/newGraphic001/fax.mp3",
  "../assets/audio/newGraphic001/fax2.mp3",
  "../assets/audio/newGraphic001/percussive.mp3",
  "../assets/audio/newGraphic001/shrillambient.mp3",
];

shuffleDT(musicDT);

initDT();

function initDT() {
  current = 0;
  audioDT = $("#dancingTriangle");
  audioDT[0].volume = 0.8;
  lenDT = audioDT.length;

  runDT(musicDT[current], audioDT[0]);
  
  audioDT[0].addEventListener("ended", function (e) {
    current++;
    if (current == lenDT) {
      current = 0;
    }
    runDT(musicDT[current], audioDT[0]);
  });

  audioDT[0].pause();

  //play audio on opening modal, pause on close
  $(".glyph--dancingTriangle").click(function () {
    if (audioDT[0].paused == false) {
      audioDT[0].pause();
    } else {
      audioDT[0].play();
    }
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--dancingTriangle").fadeToggle().css("zIndex", "9999");
    
    // Also play/stop additional modal audio
    if ($(".modalContainer--dancingTriangle").is(":visible")) {
      playModalAudio(); // Play random audio
    } else {
      stopModalAudio(); // Stop audio when modal closes
    }
  });

}

function runDT(link, $audio) {
  audioDT[0].src = link;
  audioDT[0].load();
}

function shuffleDT(array) {
  var currentIndex = array.length,
    temporaryValue,
    randomIndex;

  // While there remain elements to shuffle...
  while (0 !== currentIndex) {
    // Pick a remaining element...
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex -= 1;

    // And swap it with the current element.
    temporaryValue = array[currentIndex];
    array[currentIndex] = array[randomIndex];
    array[randomIndex] = temporaryValue;
  }

  return array;
}


//march six composite audio visual modal window scripts

var music36 = [
  "../assets/audio/newGraphic001/fax.mp3",
  "../assets/audio/newGraphic001/fax2.mp3",
  "../assets/audio/newGraphic001/percussive.mp3",
  "../assets/audio/newGraphic001/shrillambient.mp3",
];

shuffle36(music36);

init36();

function init36() {
  current = 0;
  audio36 = $("#comp3-6");
  audio36[0].volume = 0.8;
  len36 = audio36.length;

  run36(music36[current], audio36[0]);
  
  audio36[0].addEventListener("ended", function (e) {
    current++;
    if (current == len36) {
      current = 0;
    }
    run36(music36[current], audio36[0]);
  });

  audio36[0].pause();

  //play audio on opening modal, pause on close
  $(".glyph--marchComp3-6").click(function () {
    if (audio36[0].paused == false) {
      audio36[0].pause();
    } else {
      audio36[0].play();
    }
    $(".modalContainer").css("zIndex", "0");
    $(".modalContainer--marchComp3-6").fadeToggle().css("zIndex", "9999");
    
    // Also play/stop additional modal audio
    if ($(".modalContainer--marchComp3-6").is(":visible")) {
      playModalAudio(); // Play random audio
    } else {
      stopModalAudio(); // Stop audio when modal closes
    }
  });

}

function run36(link, $audio) {
  audio36[0].src = link;
  audio36[0].load();
}

function shuffle36(array) {
  var currentIndex = array.length,
    temporaryValue,
    randomIndex;

  // While there remain elements to shuffle...
  while (0 !== currentIndex) {
    // Pick a remaining element...
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex -= 1;

    // And swap it with the current element.
    temporaryValue = array[currentIndex];
    array[currentIndex] = array[randomIndex];
    array[randomIndex] = temporaryValue;
  }

  return array;
}

// beees modal click handlers

$(".glyph--beees01").click(function () {
  $(".modalContainer").css("zIndex", "0");
  $(".modalContainer--beees01").fadeToggle().css("zIndex", "9999");
  
  // Play/stop audio based on modal visibility
  if ($(".modalContainer--beees01").is(":visible")) {
    playModalAudio(); // Play random audio
  } else {
    stopModalAudio(); // Stop audio when modal closes
  }
});

$(".glyph--beees02").click(function () {
  $(".modalContainer").css("zIndex", "0");
  $(".modalContainer--beees02").fadeToggle().css("zIndex", "9999");
  
  // Play/stop audio based on modal visibility
  if ($(".modalContainer--beees02").is(":visible")) {
    playModalAudio(); // Play random audio
  } else {
    stopModalAudio(); // Stop audio when modal closes
  }
});

$(".glyph--beees03").click(function () {
  $(".modalContainer").css("zIndex", "0");
  $(".modalContainer--beees03").fadeToggle().css("zIndex", "9999");
  
  // Play/stop audio based on modal visibility
  if ($(".modalContainer--beees03").is(":visible")) {
    playModalAudio(); // Play random audio
  } else {
    stopModalAudio(); // Stop audio when modal closes
  }
});
