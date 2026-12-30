// cps=0.37 cycles=12
const chords = "<C^9 Am9 F^9 G6>"
const piano = chord(chords).voicing().struct("x ~ ~ [~ x]").s("steinway").gain(.28).lpf(2600).room(.4).release(.5)
const melody = n("0 [~ 2] 4 [1 ~] 3 [~ 5] 4 2").set(chord(chords)).mode("above:c3").voicing()
  .s("vibraphone_soft").gain("[.5 .35 .42 .35]*2").release(.4).room(.35)
const bass = note("<c2 a2 f2 g2>").struct("x ~ [~ x] ~").s("triangle").lpf(500).gain(.4).attack(.01).release(.15)
const drums = stack(
  s("bassdrum1*2").gain(.35).lpf(500),
  s("shaker_small*8").gain("[.12 .2]*4").hpf(3000),
)
arrange(
  [2, piano],
  [8, stack(piano, melody, bass, drums)],
  [2, stack(piano, melody)],
)
