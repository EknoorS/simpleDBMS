# @author Vladislav Morozov
# @date 2024-09-30

# #############################
# ####        USAGE        ####
# #############################
# Command example: python ./plot-bench.dev.py freeblockfile
# This gets sent to vitest bench for filtering files ^

import subprocess
import matplotlib.pyplot as plt
import numpy as np
from math import log10
import sys

# Errorbars are standard diviation, so look strange (not the absolute error)
errorbars = False

# What axis will have log scale (parameter, time)
logplots_x_t = [(1, 0)]
vitest_bench_out = """
 RUN  v2.1.3 /home/r0942025/team-09

 ✓ src/bench/simpledbms.bench.mts > create delete collection (#colls) 655ms
     name                                                    hz     min      max    mean     p75     p99    p995     p999      rme  samples
   · create_delete_empty_collection_(#collection) n=1  1,758.58  0.4318  22.0338  0.5686  0.4928  0.9445  1.2246  22.0338  ±14.00%      880
 ✓ src/bench/simpledbms.bench.mts > create delete collection (#colls) 644ms
     name                                                     hz     min      max    mean     p75     p99    p995     p999      rme  samples
   · create_delete_empty_collection_(#collection) n=10  1,755.58  0.4255  21.4942  0.5696  0.4863  1.0652  1.3495  21.4942  ±13.93%      878
 ✓ src/bench/simpledbms.bench.mts > create delete collection (#colls) 650ms
     name                                                      hz     min      max    mean     p75     p99    p995     p999      rme  samples
   · create_delete_empty_collection_(#collection) n=100  1,422.50  0.5633  21.6768  0.7030  0.6053  0.9757  1.2385  21.6768  ±14.20%      712
 ✓ src/bench/simpledbms.bench.mts > create delete collection (#colls) 1421ms
     name                                                     hz     min      max    mean     p75     p99    p995     p999      rme  samples
   · create_delete_empty_collection_(#collection) n=1000  878.08  0.9269  23.1761  1.1388  1.0418  2.7455  3.8869  23.1761  ±12.20%      440
 ✓ src/bench/simpledbms.bench.mts > create delete collection (#colls) 9200ms
     name                                                      hz     min      max    mean     p75     p99    p995     p999      rme  samples
   · create_delete_empty_collection_(#collection) n=10000  899.52  0.9440  20.7468  1.1117  1.0325  1.6163  1.8797  20.7468  ±10.92%      450
 ✓ src/bench/simpledbms.bench.mts > create delete document (#docs) 623ms
     name                                      hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · create_delete_document_(#docs) n=1  1,215.28  0.6959  1.6417  0.8229  0.8448  1.4078  1.5104  1.6417  ±1.20%      608
 ✓ src/bench/simpledbms.bench.mts > create delete document (#docs) 619ms
     name                                       hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · create_delete_document_(#docs) n=10  1,203.58  0.7559  1.5347  0.8309  0.8305  1.2347  1.2742  1.5347  ±0.85%      602
 ✓ src/bench/simpledbms.bench.mts > create delete document (#docs) 713ms
     name                                      hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · create_delete_document_(#docs) n=100  667.03  1.4202  1.9908  1.4992  1.4851  1.8522  1.9035  1.9908  ±0.66%      334
 ✓ src/bench/simpledbms.bench.mts > create delete document (#docs) 3261ms
     name                                       hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · create_delete_document_(#docs) n=1000  377.18  2.4123  3.3323  2.6513  2.7250  3.3057  3.3323  3.3323  ±0.80%      189
 ✓ src/bench/simpledbms.bench.mts > create delete document (#docs) 26186ms
     name                                        hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · create_delete_document_(#docs) n=10000  383.75  2.4877  2.8271  2.6058  2.6850  2.7828  2.8271  2.8271  ±0.46%      192
 ✓ src/bench/simpledbms.bench.mts > add delete field (#docs) 624ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · add_delete_field_(#docs) n=1  1,620.18  0.5531  2.2453  0.6172  0.6086  1.0613  1.1813  2.2453  ±1.19%      811
 ✓ src/bench/simpledbms.bench.mts > add delete field (#docs) 619ms
     name                                 hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · add_delete_field_(#docs) n=10  1,636.85  0.5627  1.4132  0.6109  0.6143  1.0567  1.0874  1.4132  ±1.01%      819
 ✓ src/bench/simpledbms.bench.mts > add delete field (#docs) 709ms
     name                                  hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · add_delete_field_(#docs) n=100  1,476.37  0.6332  1.4541  0.6773  0.6792  0.9839  1.0551  1.4541  ±0.84%      739
 ✓ src/bench/simpledbms.bench.mts > add delete field (#docs) 3018ms
     name                                   hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · add_delete_field_(#docs) n=1000  1,232.62  0.7558  1.3756  0.8113  0.8123  1.1250  1.1903  1.3756  ±0.78%      617
 ✓ src/bench/simpledbms.bench.mts > add delete field (#docs) 25948ms
     name                                    hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · add_delete_field_(#docs) n=10000  1,079.16  0.8674  1.2686  0.9267  0.9326  1.1567  1.1687  1.2686  ±0.59%      540
 ✓ src/bench/simpledbms.bench.mts > modify field (#docs) 623ms
     name                            hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · modify_field_(#docs) n=1  4,423.07  0.2135  0.5598  0.2261  0.2220  0.3806  0.4466  0.4961  ±0.56%     2212
 ✓ src/bench/simpledbms.bench.mts > modify field (#docs) 619ms
     name                             hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · modify_field_(#docs) n=10  3,697.43  0.2462  0.7288  0.2705  0.2659  0.5033  0.5340  0.6105  ±0.71%     1849
 ✓ src/bench/simpledbms.bench.mts > modify field (#docs) 708ms
     name                              hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · modify_field_(#docs) n=100  1,988.85  0.4540  0.7833  0.5028  0.5036  0.6778  0.6922  0.7833  ±0.54%      995
 ✓ src/bench/simpledbms.bench.mts > modify field (#docs) 2981ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · modify_field_(#docs) n=1000  1,320.58  0.6908  1.3622  0.7572  0.7477  1.0996  1.1516  1.3622  ±0.79%      661
 ✓ src/bench/simpledbms.bench.mts > modify field (#docs) 26366ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · modify_field_(#docs) n=10000  1,126.17  0.8086  1.6629  0.8880  0.9216  1.1993  1.2810  1.6629  ±0.75%      564
 ✓ src/bench/simpledbms.bench.mts > get database (#colls) 699ms
     name                             hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_database_(#colls) n=1  1,140.19  0.8063  1.3282  0.8770  0.8796  1.1606  1.2356  1.3282  ±0.80%      571
 ✓ src/bench/simpledbms.bench.mts > get database (#colls) 891ms
     name                            hz     min      max    mean     p75      p99     p995     p999     rme  samples
   · get_database_(#colls) n=10  118.03  7.7600  24.6813  8.4722  8.2512  24.6813  24.6813  24.6813  ±6.57%       60
 ✓ src/bench/simpledbms.bench.mts > get database (#colls) 4304ms
     name                              hz      min      max     mean      p75      p99     p995     p999     rme  samples
   · get_database_(#colls) n=100  11.3688  86.8636  92.2285  87.9602  87.9475  92.2285  92.2285  92.2285  ±1.27%       10
 ✓ src/bench/simpledbms.bench.mts > get database (#colls) 46556ms
     name                              hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_database_(#colls) n=1000  1.0380  936.01  987.34  963.37  967.93  987.34  987.34  987.34  ±1.13%       10
 ✓ src/bench/simpledbms.bench.mts > get collection (#colls) 676ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#colls) n=1  2,991.10  0.3050  0.7005  0.3343  0.3314  0.5824  0.6496  0.6975  ±0.75%     1496
 ✓ src/bench/simpledbms.bench.mts > get collection (#colls) 742ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#colls) n=10  2,952.24  0.3080  1.0049  0.3387  0.3367  0.6265  0.6576  0.7203  ±0.83%     1477
 ✓ src/bench/simpledbms.bench.mts > get collection (#colls) 2147ms
     name                                 hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#colls) n=100  2,697.02  0.3255  1.1415  0.3708  0.3646  0.6835  0.7183  0.9034  ±0.90%     1349
 ✓ src/bench/simpledbms.bench.mts > get collection (#colls) 17511ms
     name                                  hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#colls) n=1000  2,395.37  0.3701  0.8584  0.4175  0.4139  0.7241  0.7659  0.8379  ±0.90%     1198
 ✓ src/bench/simpledbms.bench.mts > get collection (#colls) 175432ms
     name                                   hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#colls) n=10000  2,245.69  0.3783  1.2789  0.4453  0.4453  0.8120  0.8834  1.0987  ±1.25%     1123
 ✓ src/bench/simpledbms.bench.mts > get collection (#docs) 628ms
     name                              hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#docs) n=1  9,000.20  0.1019  0.4264  0.1111  0.1111  0.2344  0.2592  0.3488  ±0.59%     4501
 ✓ src/bench/simpledbms.bench.mts > get collection (#docs) 626ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#docs) n=10  2,676.30  0.3121  0.9282  0.3737  0.3726  0.6918  0.7345  0.7838  ±0.90%     1339
 ✓ src/bench/simpledbms.bench.mts > get collection (#docs) 805ms
     name                              hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#docs) n=100  161.27  6.0470  6.7449  6.2009  6.2478  6.7449  6.7449  6.7449  ±0.50%       81
 ✓ src/bench/simpledbms.bench.mts > get collection (#docs) 5435ms
     name                                hz      min     max     mean      p75     p99    p995    p999     rme  samples
   · get_collection_(#docs) n=1000  11.2802  83.8727  106.94  88.6509  90.7880  106.94  106.94  106.94  ±5.69%       10
 ✓ src/bench/simpledbms.bench.mts > get collection (#docs) 57611ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_collection_(#docs) n=10000  1.1388  857.97  904.80  878.14  894.76  904.80  904.80  904.80  ±1.48%       10
 ✓ src/bench/simpledbms.bench.mts > get document (#docs) 628ms
     name                             hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#docs) n=1  12,025.35  0.0770  0.4515  0.0832  0.0814  0.1573  0.1768  0.2124  ±0.44%     6013
 ✓ src/bench/simpledbms.bench.mts > get document (#docs) 627ms
     name                              hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#docs) n=10  11,434.86  0.0815  0.4975  0.0875  0.0853  0.1747  0.1864  0.2649  ±0.48%     5718
 ✓ src/bench/simpledbms.bench.mts > get document (#docs) 783ms
     name                              hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#docs) n=100  8,154.75  0.1139  0.3480  0.1226  0.1206  0.2331  0.2441  0.2892  ±0.50%     4078
 ✓ src/bench/simpledbms.bench.mts > get document (#docs) 4687ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#docs) n=1000  5,574.67  0.1577  0.4676  0.1794  0.1793  0.2833  0.3228  0.4091  ±0.50%     2788
 ✓ src/bench/simpledbms.bench.mts > get document (#docs) 45220ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#docs) n=10000  5,023.53  0.1738  0.6245  0.1991  0.1979  0.4119  0.4394  0.4931  ±0.74%     2512
 ✓ src/bench/simpledbms.bench.mts > get document (#fields) 749ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#fields) n=1  10,061.49  0.0855  0.5670  0.0994  0.1018  0.2095  0.2286  0.3173  ±0.62%     5031
 ✓ src/bench/simpledbms.bench.mts > get document (#fields) 891ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#fields) n=5  10,528.50  0.0863  0.4765  0.0950  0.0922  0.2168  0.2687  0.3538  ±0.68%     5265
 ✓ src/bench/simpledbms.bench.mts > get document (#fields) 1107ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#fields) n=10  10,183.40  0.0884  0.3901  0.0982  0.0978  0.2035  0.2284  0.3085  ±0.56%     5092
 ✓ src/bench/simpledbms.bench.mts > get document (#fields) 1524ms
     name                                hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#fields) n=20  10,155.13  0.0898  0.3610  0.0985  0.0969  0.2103  0.2377  0.2927  ±0.55%     5078
 ✓ src/bench/simpledbms.bench.mts > get document (#fields) 2835ms
     name                               hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#fields) n=50  9,878.60  0.0937  0.3493  0.1012  0.1004  0.1926  0.2150  0.2925  ±0.46%     4940
 ✓ src/bench/simpledbms.bench.mts > get document (#fields) 5344ms
     name                                hz     min      max    mean     p75     p99    p995    p999     rme  samples
   · get_document_(#fields) n=100  8,576.45  0.1027  11.7464  0.1166  0.1169  0.2011  0.2230  0.3956  ±4.61%     4289
 ✓ src/bench/simpledbms.bench.mts > get field 738ms
     name                  hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_field n=1  10,929.17  0.0858  0.2640  0.0915  0.0890  0.1776  0.1902  0.2385  ±0.44%     5465
 ✓ src/bench/simpledbms.bench.mts > get field 882ms
     name                  hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_field n=5  10,881.51  0.0862  0.4712  0.0919  0.0892  0.1816  0.2058  0.2543  ±0.49%     5441
 ✓ src/bench/simpledbms.bench.mts > get field 1079ms
     name                   hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_field n=10  10,737.75  0.0871  0.4818  0.0931  0.0905  0.1777  0.1960  0.2533  ±0.47%     5369
 ✓ src/bench/simpledbms.bench.mts > get field 1495ms
     name                   hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_field n=20  10,419.94  0.0901  0.3907  0.0960  0.0933  0.2075  0.2708  0.3317  ±0.59%     5210
 ✓ src/bench/simpledbms.bench.mts > get field 2764ms
     name                   hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_field n=50  10,010.06  0.0934  0.3238  0.0999  0.0982  0.2023  0.2180  0.2727  ±0.52%     5006
 ✓ src/bench/simpledbms.bench.mts > get field 5370ms
     name                   hz     min     max    mean     p75     p99    p995    p999     rme  samples
   · get_field n=100  9,176.40  0.1031  0.3318  0.1090  0.1063  0.2142  0.2359  0.3124  ±0.48%     4589


 BENCH  Summary

  create_delete_empty_collection_(#collection) n=1 - src/bench/simpledbms.bench.mts > create delete collection (#colls)

  create_delete_empty_collection_(#collection) n=10 - src/bench/simpledbms.bench.mts > create delete collection (#colls)

  create_delete_empty_collection_(#collection) n=100 - src/bench/simpledbms.bench.mts > create delete collection (#colls)

  create_delete_empty_collection_(#collection) n=1000 - src/bench/simpledbms.bench.mts > create delete collection (#colls)

  create_delete_empty_collection_(#collection) n=10000 - src/bench/simpledbms.bench.mts > create delete collection (#colls)

  create_delete_document_(#docs) n=1 - src/bench/simpledbms.bench.mts > create delete document (#docs)

  create_delete_document_(#docs) n=10 - src/bench/simpledbms.bench.mts > create delete document (#docs)

  create_delete_document_(#docs) n=100 - src/bench/simpledbms.bench.mts > create delete document (#docs)

  create_delete_document_(#docs) n=1000 - src/bench/simpledbms.bench.mts > create delete document (#docs)

  create_delete_document_(#docs) n=10000 - src/bench/simpledbms.bench.mts > create delete document (#docs)

  add_delete_field_(#docs) n=1 - src/bench/simpledbms.bench.mts > add delete field (#docs)

  add_delete_field_(#docs) n=10 - src/bench/simpledbms.bench.mts > add delete field (#docs)

  add_delete_field_(#docs) n=100 - src/bench/simpledbms.bench.mts > add delete field (#docs)

  add_delete_field_(#docs) n=1000 - src/bench/simpledbms.bench.mts > add delete field (#docs)

  add_delete_field_(#docs) n=10000 - src/bench/simpledbms.bench.mts > add delete field (#docs)

  modify_field_(#docs) n=1 - src/bench/simpledbms.bench.mts > modify field (#docs)

  modify_field_(#docs) n=10 - src/bench/simpledbms.bench.mts > modify field (#docs)

  modify_field_(#docs) n=100 - src/bench/simpledbms.bench.mts > modify field (#docs)

  modify_field_(#docs) n=1000 - src/bench/simpledbms.bench.mts > modify field (#docs)

  modify_field_(#docs) n=10000 - src/bench/simpledbms.bench.mts > modify field (#docs)

  get_database_(#colls) n=1 - src/bench/simpledbms.bench.mts > get database (#colls)

  get_database_(#colls) n=10 - src/bench/simpledbms.bench.mts > get database (#colls)

  get_database_(#colls) n=100 - src/bench/simpledbms.bench.mts > get database (#colls)

  get_database_(#colls) n=1000 - src/bench/simpledbms.bench.mts > get database (#colls)

  get_collection_(#colls) n=1 - src/bench/simpledbms.bench.mts > get collection (#colls)

  get_collection_(#colls) n=10 - src/bench/simpledbms.bench.mts > get collection (#colls)

  get_collection_(#colls) n=100 - src/bench/simpledbms.bench.mts > get collection (#colls)

  get_collection_(#colls) n=1000 - src/bench/simpledbms.bench.mts > get collection (#colls)

  get_collection_(#colls) n=10000 - src/bench/simpledbms.bench.mts > get collection (#colls)

  get_collection_(#docs) n=1 - src/bench/simpledbms.bench.mts > get collection (#docs)

  get_collection_(#docs) n=10 - src/bench/simpledbms.bench.mts > get collection (#docs)

  get_collection_(#docs) n=100 - src/bench/simpledbms.bench.mts > get collection (#docs)

  get_collection_(#docs) n=1000 - src/bench/simpledbms.bench.mts > get collection (#docs)

  get_collection_(#docs) n=10000 - src/bench/simpledbms.bench.mts > get collection (#docs)

  get_document_(#docs) n=1 - src/bench/simpledbms.bench.mts > get document (#docs)

  get_document_(#docs) n=10 - src/bench/simpledbms.bench.mts > get document (#docs)

  get_document_(#docs) n=100 - src/bench/simpledbms.bench.mts > get document (#docs)

  get_document_(#docs) n=1000 - src/bench/simpledbms.bench.mts > get document (#docs)

  get_document_(#docs) n=10000 - src/bench/simpledbms.bench.mts > get document (#docs)

  get_document_(#fields) n=1 - src/bench/simpledbms.bench.mts > get document (#fields)

  get_document_(#fields) n=5 - src/bench/simpledbms.bench.mts > get document (#fields)

  get_document_(#fields) n=10 - src/bench/simpledbms.bench.mts > get document (#fields)

  get_document_(#fields) n=20 - src/bench/simpledbms.bench.mts > get document (#fields)

  get_document_(#fields) n=50 - src/bench/simpledbms.bench.mts > get document (#fields)

  get_document_(#fields) n=100 - src/bench/simpledbms.bench.mts > get document (#fields)

  get_field n=1 - src/bench/simpledbms.bench.mts > get field

  get_field n=5 - src/bench/simpledbms.bench.mts > get field

  get_field n=10 - src/bench/simpledbms.bench.mts > get field

  get_field n=20 - src/bench/simpledbms.bench.mts > get field

  get_field n=50 - src/bench/simpledbms.bench.mts > get field

  get_field n=100 - src/bench/simpledbms.bench.mts > get field"""
print(vitest_bench_out)
vitest_bench_out = vitest_bench_out.split("BENCH")[0]
vitest_bench_out = vitest_bench_out.split("✓")[1:] # split different describe.each[k]
vitest_bench_out = list(map(lambda x: list(filter(lambda y: y.strip() != '',x.split('\n')[1:])), vitest_bench_out)) # split by lines inside array
function_name_to_data = {}
data_keys = None
# Extract data from text
for lines in vitest_bench_out:
    keys = list(filter(lambda x: x.strip() != '',lines[0].split(' ')))
    if data_keys: assert(data_keys == keys)
    else: data_keys = keys
    params = None
    name = None
    version_to_data = {}
    for r in lines[1:]:
        n = len(keys)-1
        r = list(filter(lambda x: x.strip() != '' and x != 'slowest' and x != 'fastest',r.split(' ')))
        names = r[:-n]
        data_list = r[-n:]
        data_list[0] = data_list[0].replace(',','')
        data_list[-2] = data_list[-2][1:-1] # remove ± and %
        data_list = list(map(eval, data_list))
        data_map = {}
        for i in range(n):
            data_map[keys[i+1]] = data_list[i]
        fnname, vname = names[1], '1'#.split('_v')
        if name: assert(name == fnname)
        else: name = fnname
        params1 = {}
        for t in names[2:]:
            a, b = t.split("=")
            params1[a]=eval(b)
        if params: assert(params == params1)
        else: params = params1
        version_to_data[vname] = data_map
    if name not in function_name_to_data: function_name_to_data[name] = []
    function_name_to_data[name].append([params, version_to_data])

# function_name_to_data is {
#     function_name: [
#         { parameter: value, ... },
#         { version: { metric: time/value }}
#     ]
# }

# Horrible code, but it takes a small enough time compared to actual benchmark
colors = {
    "1": 'g',
    "vlad2305m": 'g',
}
for name, pvlist in function_name_to_data.items():
    paramc = {}
    for p, _ in pvlist:
        for k, v in p.items():
            if k not in paramc: paramc[k] = []
            if v not in paramc[k]: paramc[k].append(v)
    maxpv = max(list(map(lambda x: len(x), paramc.values())))
    primaryp = list(filter(lambda x: len(x[1]) == maxpv, paramc.items()))[0][0]
    #secondaryp = list(filter(lambda x: x != primaryp, paramc.keys()))[0]
    for k, v in paramc.items(): v.sort()

    versions = []
    for _, v in pvlist:
        for i in v.keys():
            if i not in versions: versions.append(i)

    exclude_metric = ['max', 'min', 'p75', 'p99', 'p995', 'p999', 'name', 'hz', 'rme', 'samples']
    width = len(data_keys)-len(exclude_metric)
    height = 1#len(paramc[secondaryp])

    for is_x_log, is_t_log in logplots_x_t:
        fig = plt.figure()#(figsize=[3*width, 1.5*height])
        fig.suptitle(f"Performance of {name.replace('_', ' ')}")
        cheight = -1
        for paramv in [1]:#paramc[secondaryp]:
            cheight += 1
            cwidth = -1
            for metric in data_keys:
                if metric in exclude_metric: continue
                cwidth += 1
                ax = plt.subplot2grid((height, width), (cheight, cwidth), fig=fig)
                #if cheight == 0:
                    #ax.set_title(metric)
                ax.set_xlabel(primaryp)
                yls = "time, ms"
                if cwidth == 0:
                    ax.set_ylabel(f"{yls}")
                else:
                    ax.set_ylabel(yls)
                for ver in versions:
                    x, y, yerr = [], [], []
                    c, ce = 0, len(paramc[primaryp])
                    for i in paramc[primaryp]:
                        c+=1
                        found = list(filter(lambda z: z[0][primaryp]==i, pvlist))
                        if found: found = list(filter(lambda z: z[0]==ver, found[0][1].items()))
                        if found:
                            data_list = found[0][1]
                            iy = data_list[metric]
                            x.append(i)
                            y.append(iy)
                            dy = iy*data_list['rme']/100
                            yerr.append(dy)
                        elif c==1 or c==ce:
                            x.append(log2(i) if is_x_log else i)
                            y.append(0)
                            yerr.append(0)
                    #print(x,y, yerr,ver,paramv, metric, paramc[primaryp])
                    fmt = '.-'
                    if ver in colors: fmt+=colors[ver]
                    ax.errorbar(x,y,yerr if errorbars else [0]*len(y),[0]*len(x),fmt, label=ver)
                    if is_x_log:
                        ax.set_xscale('log')
                    if is_t_log:
                        ax.set_yscale('log')
                if not is_t_log: ax.set_ylim(bottom=0)
                #ax.legend(fontsize="5")
        print(f"plot {name}{'_xlog' if is_x_log else ''}{'_tlog' if is_t_log else ''}")
        plt.tight_layout(pad=0.4, w_pad=0.5, h_pad=1.0)
        plt.draw()
        fig.savefig(f"{name}{'_xlog' if is_x_log else ''}{'_tlog' if is_t_log else ''}_bench_plot.png")

plt.show()
